// Country, currency and units: the garage's own, or one vehicle's.
export const UNIT_NAMES = {
  km: 'Kilometres', mi: 'Miles', l: 'Litres', gal_us: 'US gallons', gal_uk: 'UK gallons',
  l_100km: 'L/100 km', km_l: 'km/L', mpg_us: 'mpg (US)', mpg_uk: 'mpg (UK)', left: 'Left', right: 'Right',
};
const named = (list) => list.map((value) => ({ value, label: UNIT_NAMES[value] }));

/** Form fields. With `shared` (the garage's settings) every field can also be left to the garage. */
export function settingsFields(countries, shape, shared = null) {
  const same = (value) => (shared ? { required: false, placeholder: `Same as the garage${value ? ` (${value})` : ''}` } : { required: true });
  const country = (code) => countries.find((c) => c.country === code)?.name || code;
  const pick = (name, label, list) => ({ name, label, type: 'select', options: named(list), ...same(shared && UNIT_NAMES[shared[name]]) });
  return [
    { name: 'country', label: 'Country', type: 'select', options: [...countries.map((c) => ({ value: c.country, label: c.name })), { value: 'ZZ', label: 'Another country' }],
      placeholder: shared ? same(country(shared.country)).placeholder : 'Choose…' },
    { name: 'currency', label: 'Currency (three letters)', placeholder: shared ? same(shared.currency).placeholder : 'EUR' },
    pick('distance', 'Distance', ['km', 'mi']),
    pick('volume', 'Fuel by', ['l', 'gal_us', 'gal_uk']),
    pick('economy', 'Consumption', ['l_100km', 'km_l', 'mpg_us', 'mpg_uk']),
    shape === 'car' ? pick('steering', 'Steering wheel on the', ['left', 'right']) : null,
  ].filter(Boolean);
}

export const settingsRows = (s, { car, fuel }) => [
  ['Country', s.country && s.country !== 'ZZ' ? s.country : '—'], ['Currency', s.currency || '—'], ['Distance', UNIT_NAMES[s.distance]],
  fuel ? ['Fuel', `${UNIT_NAMES[s.volume]}, ${UNIT_NAMES[s.economy]}`] : null, car ? ['Steering wheel', UNIT_NAMES[s.steering]] : null].filter(Boolean);
