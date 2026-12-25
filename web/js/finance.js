// Finance page: the loan on the vehicle, its instalments, payments, arrears and the steps to close it.
import { h, fmt, api, at, toast, chip, icon, confirmModal, formModal, emptyState, openModal, fill } from './ui.js';
import { S, reload, go } from './state.js';
import { uploadFiles } from './forms.js';
import { planChart } from './charts.js';

const ROW_CHIP = { paid: 'ok', settled: 'ok', overdue: 'critical', due: 'attention', partial: 'advisory', upcoming: null };
const ROW_LABEL = { paid: 'Paid', settled: 'Settled', overdue: 'Overdue', due: 'Due', partial: 'Part paid', upcoming: 'Upcoming' };
const KIND_LABEL = { monthly: 'Monthly payment (interest + capital)', instalment: 'Instalment', capital: 'Capital repaid', drawdown: 'Drawdown (borrowed again)', charge: 'Charge / late fee', settlement: 'Settlement' };
const kindLabel = (k, st) => (k === 'instalment' && st.structure === 'revolving' ? 'Monthly interest' : KIND_LABEL[k]);
let showAll = false;
export const resetFinance = () => { showAll = false; };

const money = (v) => fmt.money(v, true);
const days = (d) => (d === 0 ? 'today' : d > 0 ? `in ${d} day${d === 1 ? '' : 's'}` : `${-d} day${d === -1 ? '' : 's'} ago`);
const pageHead = (title, sub, ...actions) => h('header', { class: 'page-head' },
  h('div', {}, h('h1', {}, title), sub ? h('p', { class: 'muted' }, sub) : null),
  h('div', { class: 'page-actions' }, actions));
const tile = (value, label, note, kind) => h('div', { class: 'tile' },
  h('span', { class: 'tile-value' }, value),
  h('span', { class: 'tile-label' }, kind ? h('i', { class: `dot dot-${kind}` }) : null, label),
  note ? h('span', { class: 'tile-note' }, note) : null);

// ---------------------------------------------------------------- forms

export function loanForm(loan) {
  const editing = !!loan;
  formModal({
    title: editing ? `Edit ${loan.id}` : 'Add the loan',
    submitLabel: editing ? 'Save' : 'Add loan',
    wide: true,
    intro: 'Copy these from the lender\'s offer letter. Equal instalments: give the monthly instalment if you have it '
      + '(the rate is then worked out from it). Revolving (a credit line): give the rate; interest is paid monthly and '
      + 'the capital any time before the facility ends.',
    values: editing ? { ...loan, remind_days: (loan.remind_days || []).join(', ') }
      : { structure: 'amortising', rate_type: 'reducing', remind_days: '7, 3, 1, 0', grace_days: 0, start_date: S.data.vehicle.purchase_date || '' },
    fields: [
      { name: 'lender', label: 'Lender', required: true },
      { name: 'product', label: 'Product' },
      { name: 'account', label: 'Facility / agreement no.' },
      { name: 'contact', label: 'Branch or officer' },
      { name: 'principal', label: `Amount financed (${fmt.currency.trim()})`, type: 'number', required: true },
      { name: 'term_months', label: 'Term (months)', type: 'number', required: true },
      { name: 'instalment', label: 'Monthly instalment', type: 'number' },
      { name: 'rate_pa', label: 'Interest rate (% a year)', type: 'number' },
      { name: 'structure', label: 'How it is repaid', type: 'select', required: true, options: [{ value: 'amortising', label: 'Equal monthly instalments' }, { value: 'revolving', label: 'Revolving: interest monthly, capital any time' }] },
      { name: 'maturity', label: 'Facility ends (revolving)', type: 'date', hint: 'Blank: start date + term.' },
      { name: 'rate_type', label: 'Rate type', type: 'select', options: [{ value: 'reducing', label: 'Reducing balance' }, { value: 'flat', label: 'Flat' }] },
      { name: 'first_due', label: 'First instalment due', type: 'date', required: true },
      { name: 'start_date', label: 'Money paid out on', type: 'date' },
      { name: 'grace_days', label: 'Days of grace before late', type: 'number' },
      { name: 'late_rate_pa', label: 'Default interest (% a year)', type: 'number', hint: 'For the arrears estimate only.' },
      { name: 'settlement_fee_pct', label: 'Early settlement fee (%)', type: 'number', hint: 'Of the principal still owed.' },
      { name: 'remind_days', label: 'Remind me (days before)', hint: 'e.g. 7, 3, 1, 0', span: true },
      { name: 'notes', label: 'Notes', type: 'textarea', span: true, rows: 2 },
    ],
    async onSubmit(v) {
      const body = { ...v, remind_days: v.remind_days.split(',').map((x) => x.trim()).filter(Boolean) };
      if (editing) await api('PATCH', `/api/loans/${loan.id}`, body);
      else await api('POST', '/api/loans', body);
      await reload();
      toast(editing ? 'Loan saved' : 'Loan added');
    },
  });
}

export function paymentForm(st, defaults = {}) {
  const next = st.next;
  formModal({
    title: 'Record a payment',
    submitLabel: 'Record payment',
    intro: next ? `Next due: ${st.structure === 'revolving' ? 'interest' : `instalment ${next.n}`}, ${money(next.amount - next.paid)} on ${fmt.date(next.due)}. `
      + (st.structure === 'revolving' ? 'Monthly interest is matched to the oldest unpaid month; capital repaid lowers the interest from that day on.'
        : 'A payment is matched to the oldest unpaid instalment.') : null,
    values: { date: S.data.today, ...(st.structure === 'revolving' && st.plans?.fixed?.monthly
      ? { kind: 'monthly', amount: st.plans.fixed.monthly } : { kind: 'instalment', amount: next ? (next.amount - next.paid).toFixed(2) : '' }), ...defaults },
    fields: [
      { name: 'amount', label: 'Amount paid', type: 'number', required: true },
      { name: 'date', label: 'Date paid', type: 'date', required: true },
      { name: 'kind', label: 'What it was', type: 'select', options: Object.keys(KIND_LABEL)
        .filter((k) => st.structure === 'revolving' || (k !== 'capital' && k !== 'drawdown' && k !== 'monthly')).map((value) => ({ value, label: kindLabel(value, st) })) },
      { name: 'method', label: 'How', placeholder: 'e.g. bank transfer, direct debit' },
      { name: 'reference', label: 'Receipt / reference no.', span: true },
      { name: 'notes', label: 'Notes', type: 'textarea', span: true, rows: 2 },
      { name: 'files', label: 'Attach the receipt', type: 'files', span: true },
    ],
    async onSubmit(v) {
      const { files, ...body } = v;
      if (body.kind === 'settlement' && !(await confirmModal('Record this as the final settlement?',
        'The loan is marked settled and the remaining instalments are closed.', 'Settle'))) return;
      const pay = await api('POST', '/api/payments', { ...body, loan: st.loan.id });
      if (files && files.length) await uploadFiles(files, { link: pay.id, date: pay.date, category: 'finance' });
      await reload();
      toast(pay.parts ? `Recorded ${pay.parts.join(' + ')} (interest + capital)` : `Recorded ${pay.id}`);
    },
  });
}

function instalmentForm(loan, row) {
  formModal({
    title: `Instalment ${row.n}`,
    submitLabel: 'Save',
    intro: 'Change this one if the lender\'s schedule differs (the first or last instalment often does).',
    values: { amount: row.amount, due: row.due },
    fields: [{ name: 'amount', label: 'Amount', type: 'number' }, { name: 'due', label: 'Due date', type: 'date' }],
    async onSubmit(v) { await api('PUT', `/api/loans/${loan.id}/instalments/${row.n}`, v); await reload(); },
  });
}

export async function calendarDialog(reset = false) {
  const { key } = await api('POST', '/api/calendar', { reset });
  const url = `${location.origin}/calendar.ics?key=${key}`;
  const input = h('input', { type: 'text', class: 'cal-url', readonly: true, value: url, onclick: (e) => e.target.select() });
  openModal({
    title: 'Garage dates in your calendar',
    body: h('div', { class: 'form-intro' },
      h('p', {}, 'Subscribe to this address and the dates of every vehicle in use show up in your calendar, with alerts before each one: '
        + 'loan payments, insurance and registration renewals, your reminders, and service items (oil, brake fluid, …). '
        + 'Items due by use are placed on the date your recent use should reach them. Paid or done items drop off when the calendar next refreshes.'),
      input,
      h('ul', { class: 'plain' },
        h('li', {}, h('strong', {}, 'iPhone / Mac: '), 'Settings → Calendar → Accounts → Add subscribed calendar (keeps the alerts).'),
        h('li', {}, h('strong', {}, 'Google Calendar: '), 'Other calendars → + → From URL (Google skips the alerts and refreshes about once a day).')),
      h('p', { class: 'muted' }, 'Already subscribed? Nothing to do: the same address now carries everything. '
        + 'Anyone with it can see the dates and amounts. Make a new one if it leaks; the old one stops working.')),
    actions: [
      { label: 'Make a new address', onClick: async (close) => { close(); await calendarDialog(true); } },
      { label: 'Copy', kind: 'primary', onClick: async (close) => { await navigator.clipboard.writeText(url); toast('Copied'); close(); } },
    ],
  });
}

// ---------------------------------------------------------------- page

export function financePage(root) {
  const fin = S.data.finance || { loans: [] };
  if (!fin.loans.length) {
    fill(root, pageHead('Finance', 'The loan on the vehicle: instalments, payments and closing it off.'),
      emptyState('No loan added yet', 'Add the terms from the lender\'s offer letter and the garage tracks every instalment, '
        + 'reminds you before each one, and lists what to do after the last payment.',
      h('button', { class: 'btn primary', type: 'button', onclick: () => loanForm() }, icon('plus'), 'Add the loan')));
    return;
  }
  const live = fin.loans.filter((x) => x.loan.status === 'active');
  const st = live[0] || fin.loans[0];
  requestAnimationFrame(drawPlanChart);
  fill(root, ...(st.structure === 'revolving' ? revolvingView(st) : loanView(st)).filter(Boolean), ...fin.loans.filter((x) => x !== st).map((x) => h('section', {},
    h('h2', {}, `${x.loan.id} · ${x.loan.lender} ${x.loan.product || ''}`), h('p', { class: 'muted' }, `${x.loan.status} · ${money(x.paid)} paid`))));
}

// ---------------------------------------------------------------- pay-off plans

const PLAN_COLORS = ['#338ced', '#e76624'];      // first two validated categorical slots (see charts.js)
let chartData = null;

function drawPlanChart() {
  const host = document.getElementById('plan-chart');
  if (!host || !chartData) return;
  planChart(host, chartData.series, { ref: chartData.ref, marker: chartData.marker });
}

function planSummary(r, color, title, input) {
  if (!r || r.error) {
    return h('div', { class: 'card plan-card' }, h('h3', {}, h('i', { class: 'key', style: { background: color } }), title), input,
      h('p', { class: 'form-error' }, r?.error || 'No projection.'));
  }
  return h('div', { class: 'card plan-card' },
    h('h3', {}, h('i', { class: 'key', style: { background: color } }), title), input,
    h('dl', { class: 'plan-facts' },
      h('dt', {}, r.mode === 'months' ? 'Pay each month' : 'Paid off'), h('dd', {}, r.mode === 'months' ? h('strong', {}, money(r.monthly)) : h('strong', {}, fmt.date(r.end_date))),
      h('dt', {}, r.mode === 'months' ? 'Paid off' : 'Payments'), h('dd', {}, r.mode === 'months' ? fmt.date(r.end_date) : `${r.months} months (last ${money(r.last_payment)})`),
      h('dt', {}, 'Interest in total'), h('dd', {}, money(r.total_interest)),
      h('dt', {}, 'You pay in total'), h('dd', {}, money(r.total_paid))),
    r.beyond_maturity
      ? h('p', { class: 'plan-warn' }, chip('attention', 'Runs past the facility end'),
        ` ${money(r.balance_at_maturity)} would still be drawn on ${fmt.date(r.maturity)}: confirm the term with the lender, renew, or plan a lump sum then.`)
      : h('p', { class: 'muted' }, `Clears it before the facility ends (${fmt.date(r.maturity)}).`));
}

function plansSection(st) {
  const p = st.plans;
  if (!p) return null;
  const loan = st.loan;
  const save = async (body) => {
    try { await api('PATCH', `/api/loans/${loan.id}`, body); await reload(); } catch (err) { toast(err.message, 'error'); }
  };
  const field = (label, value, key, stepv) => h('label', { class: 'plan-input' }, h('span', {}, label),
    h('input', { type: 'number', min: 1, step: stepv, value, onchange: (e) => e.target.value && save({ [key]: e.target.value }) }));
  const fixedTitle = `${fmt.money(p.fixed.monthly)} a month`;
  const targetTitle = `Finish in ${p.target.target_months} months`;
  const today = S.data.today;
  const pts = (r) => (r && r.rows ? [{ date: today, balance: st.capital_outstanding }, ...r.rows.map((x) => ({ date: x.due, balance: x.balance }))] : []);
  chartData = {
    series: [
      { label: fixedTitle, short: fmt.money(p.fixed.monthly) + '/mo', color: PLAN_COLORS[0], points: pts(p.fixed) },
      { label: targetTitle, short: `${p.target.target_months} months`, color: PLAN_COLORS[1], points: pts(p.target) },
    ].filter((x) => x.points.length),
    ref: { label: 'Interest only', points: [{ date: today, balance: st.capital_outstanding }, { date: st.maturity, balance: st.capital_outstanding }] },
    marker: { date: st.maturity, label: 'Facility ends' },
  };
  return h('section', {}, h('h2', {}, 'Pay-off plans'),
    h('p', { class: 'muted' }, 'Each month-end payment covers that month\'s interest first; the rest comes off the capital, which lowers the next month\'s interest. '
      + 'Record it as one "Monthly payment" and the garage splits it the same way. Change the numbers to see a different plan; they are saved.'),
    h('div', { class: 'plan-grid' },
      planSummary(p.fixed, PLAN_COLORS[0], 'Fixed amount', field(`Pay a month${fmt.currency ? ` (${fmt.currency.trim()})` : ''}`, p.fixed.monthly, 'plan_monthly', 'any')),
      planSummary(p.target, PLAN_COLORS[1], 'Finish by a set time', field('Months to finish', p.target.target_months, 'plan_months', 1))),
    h('div', { class: 'card' },
      h('div', { class: 'chart-legend' },
        ...chartData.series.map((x) => h('span', {}, h('i', { style: { background: x.color } }), x.label)),
        h('span', {}, h('i', { class: 'dash' }), 'Interest only (capital at the end)')),
      h('div', { id: 'plan-chart' }),
      h('p', { class: 'muted note' }, 'Projections at the current rate, from today\'s balance; the lender\'s figures will differ slightly.')),
    h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
      h('thead', {}, h('tr', {}, ['Pay a month', 'Months', 'Paid off', 'Interest in total', `Still drawn on ${fmt.date(st.maturity)}`].map((t) => h('th', {}, t)))),
      h('tbody', {}, p.compare.map((c) => h('tr', {},
        h('td', { class: 'num' }, fmt.money(c.monthly)),
        h('td', {}, c.months ?? '—'),
        h('td', {}, c.end_date ? fmt.date(c.end_date) : 'never'),
        h('td', { class: 'num' }, c.total_interest != null ? money(c.total_interest) : '—'),
        h('td', { class: 'num' }, c.beyond_maturity ? money(c.balance_at_maturity) : chip('ok', 'Nothing')))),
        h('tr', { class: 'muted' },
          h('td', {}, 'Interest only'), h('td', {}, '—'), h('td', {}, fmt.date(st.maturity)),
          h('td', { class: 'num' }, money(p.fixed.interest_only_until_maturity)), h('td', { class: 'num' }, money(st.capital_outstanding)))))));
}

function revolvingView(st) {
  const loan = st.loan;
  const active = loan.status === 'active';
  const next = st.next;
  const shared = loanView(st);
  const tail = shared.slice(shared.findIndex((x) => x && x.tagName === 'SECTION' && x.textContent.startsWith('Payments')));
  const rows = showAll ? st.schedule : st.schedule.slice(Math.max(0, st.schedule.findIndex((r) => r.state !== 'paid') - 2)).slice(0, 8);
  const chunk = 10 ** Math.max(0, Math.floor(Math.log10(loan.principal || 1)));      // a round sum for the example below
  const pay = (kind, amount) => paymentForm(st, { kind, amount: amount != null ? Number(amount).toFixed(2) : '' });
  return [
    pageHead(`${loan.lender} ${loan.product || ''}`.trim(),
      [loan.account ? `Facility ${loan.account}` : null, `${money(loan.principal)} drawn ${fmt.date(loan.start_date)}`,
        `${loan.rate_pa}% a year, interest only`, `ends ${fmt.date(st.maturity)}`].filter(Boolean).join(' · '),
      h('button', { class: 'btn', type: 'button', onclick: () => calendarDialog() }, icon('calendar'), 'Add to calendar'),
      h('button', { class: 'btn', type: 'button', onclick: () => loanForm(loan) }, icon('edit'), 'Edit terms'),
      active ? h('button', { class: 'btn', type: 'button', onclick: () => pay('capital') }, 'Repay capital') : null,
      active ? h('button', { class: 'btn primary', type: 'button', onclick: () => paymentForm(st) }, icon('plus'), 'Record payment') : null),
    h('div', { class: 'tiles' },
      active && next ? tile(fmt.money(next.amount - next.paid), 'Next interest payment', `${fmt.date(next.due)} · ${days(next.days_left)}`,
        next.state === 'overdue' ? 'critical' : next.days_left <= 7 ? 'attention' : 'ok')
        : tile(loan.status === 'closed' ? 'Closed' : 'Settled', 'Facility', loan.settled_date ? fmt.date(loan.settled_date) : null, 'ok'),
      tile(fmt.money(st.capital_outstanding), 'Capital to repay', active ? `by ${fmt.date(st.maturity)} · ${days(st.days_to_maturity)}` : null,
        st.capital_overdue ? 'critical' : st.days_to_maturity <= 60 ? 'attention' : null),
      tile(fmt.money(st.interest_per_month), 'Interest a month now', `${fmt.money(st.interest_per_day)} a day`),
      tile(st.overdue_count ? fmt.money(st.arrears) : 'None', 'Arrears', st.overdue_count ? `${st.arrears_days} days overdue` : 'all paid on time so far', st.overdue_count ? 'critical' : 'ok')),
    h('div', { class: 'card progress-card' },
      h('div', { class: 'progress', role: 'progressbar', 'aria-valuenow': st.percent, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': 'Share of the capital repaid' },
        h('span', { style: `width:${Math.min(100, st.percent)}%` })),
      h('p', { class: 'muted' }, `${st.percent}% of the capital repaid (${money(st.capital_paid)}). Interest paid so far ${money(st.paid)}`
        + (st.charges_paid ? `, charges ${money(st.charges_paid)}` : '') + '.')),
    st.overdue_count ? h('div', { class: 'card alert-card' },
      h('h3', {}, chip('critical', 'In arrears')),
      h('p', {}, `${money(st.arrears)} overdue; the oldest is ${st.arrears_days} days late.`
        + (st.late_estimate ? ` Late charges so far are roughly ${money(st.late_estimate)}.` : '')),
      h('p', { class: 'muted' }, 'Pay the oldest first and ask the lender for the exact arrears and charges; the vehicle is usually their security.')) : null,
    h('div', { class: 'card' },
      h('h3', {}, 'How this facility works'),
      h('p', {}, 'A revolving facility works like an overdraft secured on the vehicle: interest builds up day by day on the amount drawn and is paid every month; the capital can be paid back any time (in parts or all at once) before the facility ends, and you can draw again within the limit.'),
      active && st.capital_outstanding > 0 ? h('p', {}, `Every month the ${money(st.capital_outstanding)} stays drawn costs about `, h('strong', {}, money(st.interest_per_month)),
        `; each ${fmt.money(chunk)} paid back saves about ${money(chunk * loan.rate_pa / 100 / 12)} a month. Clearing it today would take about `,
        h('strong', {}, money(st.settlement_estimate)), ' (capital plus interest since the last month end).') : null,
      h('p', { class: 'muted' }, 'Figures are worked out at the rate shown; the lender\'s statement and settlement letter are the authority.')),
    plansSection(st),
    h('section', {}, h('h2', {}, 'Monthly interest', h('button', { class: 'link small', type: 'button', onclick: () => { showAll = !showAll; reload(); } },
      showAll ? 'Show around today' : `Show all ${st.schedule.length}`)),
      h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
        h('thead', {}, h('tr', {}, ['#', 'Due', 'Period', 'Interest', 'Capital drawn', 'Status', ''].map((t) => h('th', {}, t)))),
        h('tbody', {}, rows.map((r) => h('tr', { class: r.state === 'overdue' ? 'row-alert' : '' },
          h('td', {}, r.n),
          h('td', {}, fmt.date(r.due), r.state !== 'paid' && r.state !== 'settled' ? h('span', { class: 'sub' }, days(r.days_left)) : null),
          h('td', { class: 'muted' }, `${fmt.date(r.from)} – ${fmt.date(r.due)}`, h('span', { class: 'sub' }, `${r.days} days`)),
          h('td', { class: 'num' }, money(r.amount), r.estimated ? h('span', { class: 'sub' }, 'estimate') : null),
          h('td', { class: 'num muted' }, money(r.balance)),
          h('td', {}, ROW_CHIP[r.state] ? chip(ROW_CHIP[r.state], ROW_LABEL[r.state]) : h('span', { class: 'muted' }, ROW_LABEL[r.state]),
            r.state === 'paid' && r.paid_date ? h('span', { class: 'sub' }, `${fmt.date(r.paid_date)}${r.late_days ? ` · ${r.late_days} days late` : ''}`)
              : r.paid ? h('span', { class: 'sub' }, `${money(r.paid)} paid`) : null),
          h('td', { class: 'row-actions' },
            active && r.state !== 'paid' && r.n === next?.n ? h('button', { class: 'btn small', type: 'button', onclick: () => paymentForm(st) }, 'Pay') : null,
            active && r.state !== 'paid' ? h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Set the amount for month ${r.n}`, title: 'Enter the amount from the lender\'s statement', onclick: () => instalmentForm(loan, r) }, icon('edit')) : null)))))),
      h('p', { class: 'muted note' }, `Capital of ${money(st.capital_outstanding)} is due by ${fmt.date(st.maturity)}. When the lender's statement shows a different interest figure, click the pencil and enter it.`)),
    ...tail,
  ];
}

function loanView(st) {
  const loan = st.loan;
  const active = loan.status === 'active';
  const next = st.next;
  const rate = `${st.rate_effective_pa.toFixed(2)}% a year reducing${st.rate_note ? ` (${st.rate_note})` : ''}`;
  const rows = showAll ? st.schedule : (() => {
    const i = st.schedule.findIndex((r) => r.state !== 'paid' && r.state !== 'settled');
    const first = i < 0 ? st.schedule.length : i;
    return st.schedule.slice(Math.max(0, first - 3), first + 9);
  })();
  const docs = (id) => S.data.documents.filter((d) => d.link === id);
  const arrears = st.overdue_count
    ? h('div', { class: 'card alert-card' },
      h('h3', {}, chip('critical', 'In arrears')),
      h('p', {}, `${money(st.arrears)} overdue across ${st.overdue_count} instalment${st.overdue_count > 1 ? 's' : ''}; the oldest was due ${st.arrears_days} days ago.`
        + (st.late_estimate ? ` Late charges so far are roughly ${money(st.late_estimate)}.` : '')),
      h('p', { class: 'muted' }, 'Pay the oldest first and ask the lender for the exact arrears and charges; arrears can lead to the vehicle being repossessed.'))
    : null;

  return [
    pageHead(`${loan.lender} ${loan.product || ''}`.trim(),
      [loan.account ? `Facility ${loan.account}` : null, `${money(loan.principal)} over ${loan.term_months} months`, rate].filter(Boolean).join(' · '),
      h('button', { class: 'btn', type: 'button', onclick: () => calendarDialog() }, icon('calendar'), 'Add to calendar'),
      h('button', { class: 'btn', type: 'button', onclick: () => loanForm(loan) }, icon('edit'), 'Edit terms'),
      active ? h('button', { class: 'btn primary', type: 'button', onclick: () => paymentForm(st) }, icon('plus'), 'Record payment') : null),
    h('div', { class: 'tiles' },
      active && next ? tile(fmt.money(next.amount - next.paid), `Next: instalment ${next.n}`, `${fmt.date(next.due)} · ${days(next.days_left)}`,
        next.state === 'overdue' ? 'critical' : next.days_left <= 7 ? 'attention' : 'ok') : tile(loan.status === 'closed' ? 'Closed' : 'Settled', 'Loan', loan.settled_date ? fmt.date(loan.settled_date) : null, 'ok'),
      tile(fmt.money(st.paid), 'Paid so far', `${st.instalments_paid} of ${st.instalments_total} instalments`),
      tile(fmt.money(st.remaining), 'Still to pay', active ? `last instalment ${fmt.date(st.end_date)}` : null),
      tile(st.overdue_count ? fmt.money(st.arrears) : 'None', 'Arrears', st.overdue_count ? `${st.arrears_days} days overdue` : 'all paid on time so far', st.overdue_count ? 'critical' : 'ok')),
    h('div', { class: 'card progress-card' },
      h('div', { class: 'progress', role: 'progressbar', 'aria-valuenow': st.percent, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': 'Share of the loan paid' },
        h('span', { style: `width:${Math.min(100, st.percent)}%` })),
      h('p', { class: 'muted' }, `${st.percent}% of ${money(st.total_payable)} paid (${money(loan.principal)} borrowed + about ${money(st.total_interest)} interest).`
        + (st.charges_paid ? ` Charges paid on top: ${money(st.charges_paid)}.` : ''))),
    arrears,
    active && st.settlement_estimate ? h('div', { class: 'card' },
      h('h3', {}, 'Paying it off early'),
      h('p', {}, `Settling today would cost roughly `, h('strong', {}, money(st.settlement_estimate)),
        ` instead of the ${money(st.remaining)} still scheduled, saving about ${money(st.settlement_saves)} of interest.`),
      h('p', { class: 'muted' }, `Principal still owed is about ${money(st.outstanding_principal)}. This is an estimate at the rate above`
        + (loan.settlement_fee_pct ? `, with the ${loan.settlement_fee_pct}% settlement fee` : ', with no settlement fee entered')
        + '; ask the lender for a settlement letter with the exact figure before paying.')) : null,
    h('section', {}, h('h2', {}, 'Instalments', h('button', { class: 'link small', type: 'button', onclick: () => { showAll = !showAll; reload(); } },
      showAll ? 'Show around today' : `Show all ${st.schedule.length}`)),
      h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
        h('thead', {}, h('tr', {}, ['#', 'Due', 'Amount', 'Interest', 'Principal', 'Owed after', 'Status', ''].map((t) => h('th', {}, t)))),
        h('tbody', {}, rows.map((r) => h('tr', { class: r.state === 'overdue' ? 'row-alert' : '' },
          h('td', {}, r.n),
          h('td', {}, fmt.date(r.due), r.state !== 'paid' && r.state !== 'settled' ? h('span', { class: 'sub' }, days(r.days_left)) : null),
          h('td', { class: 'num' }, money(r.amount)),
          h('td', { class: 'num muted' }, money(r.interest)),
          h('td', { class: 'num muted' }, money(r.principal)),
          h('td', { class: 'num muted' }, money(r.balance)),
          h('td', {}, ROW_CHIP[r.state] ? chip(ROW_CHIP[r.state], ROW_LABEL[r.state]) : h('span', { class: 'muted' }, ROW_LABEL[r.state]),
            r.state === 'paid' ? h('span', { class: 'sub' }, `${fmt.date(r.paid_date)}${r.late_days ? ` · ${r.late_days} days late` : ''}`)
              : r.paid ? h('span', { class: 'sub' }, `${money(r.paid)} paid`) : null),
          h('td', { class: 'row-actions' },
            active && r.state !== 'paid' && r.n === next?.n ? h('button', { class: 'btn small', type: 'button', onclick: () => paymentForm(st) }, 'Pay') : null,
            active && r.state !== 'paid' ? h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Edit instalment ${r.n}`, onclick: () => instalmentForm(loan, r) }, icon('edit')) : null)))))),
      h('p', { class: 'muted note' }, 'The interest and principal split is worked out at the rate shown; the lender\'s statement is the authority.')),
    h('section', {}, h('h2', {}, 'Payments'),
      st.payments.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
        h('thead', {}, h('tr', {}, ['Date', 'Amount', 'What', 'How / reference', 'Covers', ''].map((t) => h('th', {}, t)))),
        h('tbody', {}, [...st.payments].reverse().map((p) => h('tr', {},
          h('td', {}, fmt.date(p.date), h('span', { class: 'sub' }, p.id)),
          h('td', { class: 'num' }, money(p.amount)),
          h('td', {}, kindLabel(p.kind, st)),
          h('td', {}, p.method || '—', p.reference ? h('span', { class: 'sub' }, p.reference) : null),
          h('td', {}, st.schedule.filter((r) => r.payments.includes(p.id)).map((r) => r.n).join(', ') || '—'),
          h('td', { class: 'row-actions' },
            ...docs(p.id).map((d) => h('a', { class: 'icon-btn', href: at(`/files/${encodeURIComponent(d.stored)}`), target: '_blank', rel: 'noopener', title: d.name, 'aria-label': `Open ${d.name}` }, icon('file'))),
            h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Delete payment', onclick: async () => {
              if (await confirmModal('Delete this payment?', `${p.id}: ${money(p.amount)} on ${fmt.date(p.date)}`)) {
                try { await api('DELETE', `/api/payments/${p.id}`); await reload(); } catch (err) { toast(err.message, 'error'); }
              } } }, icon('trash'))))))))
        : h('p', { class: 'muted note' }, 'No payments recorded yet.')),
    h('section', {}, h('h2', {}, 'Closing the loan'),
      h('p', { class: 'muted' }, 'What to do after the last payment so the lender is taken off the registration. Typical steps; confirm the list with the lender.'),
      h('ul', { class: 'checklist' }, loan.steps.map((s) => h('li', { class: s.done ? 'done' : '' },
        h('label', {}, h('input', { type: 'checkbox', checked: s.done, onchange: async (e) => {
          try { await api('POST', `/api/loans/${loan.id}/steps/${s.id}`, { done: e.target.checked }); await reload(); } catch (err) { toast(err.message, 'error'); }
        } }), h('span', {}, s.title), s.date ? h('span', { class: 'muted' }, ` · ${fmt.date(s.date)}`) : null))))),
    loan.notes ? h('section', {}, h('h2', {}, 'Notes'), h('p', { class: 'pre' }, loan.notes)) : null,
    h('p', { class: 'muted note' }, `Reminders: subscribe the calendar above, and Telegram messages arrive each morning when set up (${S.data.app.cli} notify setup).`),
  ];
}
