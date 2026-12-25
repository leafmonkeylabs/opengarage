// What the owner reads and types. The API always speaks kilometres (or engine hours) and litres (or kWh);
// this file turns those into the units chosen in Settings, and back. Mirrors garage/units.py.
const KM_PER_MILE = 1.609344;
const LITRES = { l: 1, gal_us: 3.785411784, gal_uk: 4.54609 };
const VOLUME_LABEL = { l: 'L', gal_us: 'gal', gal_uk: 'gal', kwh: 'kWh' };
const CURRENCY_PREFIX = {
  AUD: 'A$', BRL: 'R$', CAD: 'C$', CNY: 'CN¥', EUR: '€', GBP: '£', HKD: 'HK$', INR: '₹', JPY: '¥', KRW: '₩', LKR: 'Rs ',
  MXN: 'MX$', MYR: 'RM', NZD: 'NZ$', NGN: '₦', NPR: 'Rs ', PHP: '₱', PKR: 'Rs ', SGD: 'S$', THB: '฿', TRY: '₺', USD: '$', VND: '₫', ZAR: 'R',
};

export const prefixFor = (currency) => {
  const code = String(currency || '').toUpperCase();
  return CURRENCY_PREFIX[code] || (code ? `${code} ` : '');
};

export const U = {
  distance: 'km', volume: 'l', economyUnit: 'l_100km', hours: false, electric: false, currency: '',

  set({ settings = {}, pack = null, currency = '' } = {}) {
    this.hours = pack?.meter === 'hours';
    this.electric = pack?.fuel === 'electric';
    this.distance = this.hours ? 'h' : settings.distance || 'km';
    this.volume = this.electric ? 'kwh' : settings.volume || 'l';
    this.economyUnit = settings.economy || 'l_100km';
    this.currency = prefixFor(currency);
  },
  get meterName() { return this.hours ? 'Engine hours' : 'Odometer'; },
  get volumeLabel() { return VOLUME_LABEL[this.volume]; },
  get volumeWord() { return this.electric ? 'kWh' : this.volume === 'l' ? 'Litres' : 'Gallons'; },

  fromUse(v) { return v == null || v === '' ? null : this.distance === 'mi' ? v / KM_PER_MILE : Number(v); },
  /** What was typed, as stored. Text that is not a number goes through untouched so the server can explain. */
  toUse(text) { return this.scale(text, this.distance === 'mi' ? KM_PER_MILE : 1); },
  fromVol(v) { return v == null ? null : v / (LITRES[this.volume] || 1); },
  toVol(text) { return this.scale(text, LITRES[this.volume] || 1); },
  scale(text, by) {
    const s = String(text ?? '').trim();
    if (!s) return '';
    const n = Number(s.replace(/[ ,_]/g, ''));
    return by === 1 || !Number.isFinite(n) ? s : n * by;
  },
  /** A price per litre or kWh, in the owner's volume unit. */
  price(perLitre) { return perLitre == null ? null : perLitre * (LITRES[this.volume] || 1); },
  /** [number, unit] from litres (or kWh) per 100 km (or per 100 hours). */
  economy(per100) {
    const unit = this.hours ? `${this.volumeLabel}/h`
      : this.electric ? (this.distance === 'mi' ? 'mi/kWh' : 'kWh/100 km')
        : { km_l: 'km/L', mpg_us: 'mpg', mpg_uk: 'mpg' }[this.economyUnit] || 'L/100 km';
    if (!per100) return [null, unit];
    if (this.hours) return [this.fromVol(per100) / 100, unit];
    if (this.electric) return [this.distance === 'mi' ? 100 / per100 / KM_PER_MILE : per100, unit];
    if (this.economyUnit === 'km_l') return [100 / per100, unit];
    if (this.economyUnit === 'mpg_us' || this.economyUnit === 'mpg_uk') {
      return [100 / per100 / KM_PER_MILE * LITRES[this.economyUnit === 'mpg_us' ? 'gal_us' : 'gal_uk'], unit];
    }
    return [per100, unit];
  },
};
