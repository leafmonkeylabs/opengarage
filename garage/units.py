"""Units, currency and country defaults.

The garage always stores kilometres or engine hours, and litres (kWh for an electric vehicle). These helpers
turn that into what the owner reads and types, using db["settings"].
"""
from __future__ import annotations

KM_PER_MILE = 1.609344
LITRES = {"l": 1.0, "gal_us": 3.785411784, "gal_uk": 4.54609}

DISTANCES = ["km", "mi"]
VOLUMES = ["l", "gal_us", "gal_uk"]
ECONOMIES = ["l_100km", "km_l", "mpg_us", "mpg_uk"]
STEERING = ["left", "right"]

DEFAULTS = {"distance": "km", "volume": "l", "economy": "l_100km", "country": "", "steering": "left"}

# country: name, currency, driving side, distance, volume, economy, what the yearly paperwork is called
COUNTRIES = {
    "AE": ("United Arab Emirates", "AED", "left", "km", "l", "l_100km", "Registration (mulkiya)"),
    "AR": ("Argentina", "ARS", "left", "km", "l", "l_100km", None),
    "AT": ("Austria", "EUR", "left", "km", "l", "l_100km", None),
    "AU": ("Australia", "AUD", "right", "km", "l", "l_100km", "Registration (rego)"),
    "BD": ("Bangladesh", "BDT", "right", "km", "l", "km_l", None),
    "BE": ("Belgium", "EUR", "left", "km", "l", "l_100km", None),
    "BR": ("Brazil", "BRL", "left", "km", "l", "km_l", None),
    "CA": ("Canada", "CAD", "left", "km", "l", "l_100km", "Registration"),
    "CH": ("Switzerland", "CHF", "left", "km", "l", "l_100km", None),
    "CZ": ("Czechia", "CZK", "left", "km", "l", "l_100km", None),
    "DE": ("Germany", "EUR", "left", "km", "l", "l_100km", "Main inspection (HU)"),
    "DK": ("Denmark", "DKK", "left", "km", "l", "km_l", None),
    "ES": ("Spain", "EUR", "left", "km", "l", "l_100km", "Inspection (ITV)"),
    "FI": ("Finland", "EUR", "left", "km", "l", "l_100km", None),
    "FR": ("France", "EUR", "left", "km", "l", "l_100km", "Inspection (contrôle technique)"),
    "GB": ("United Kingdom", "GBP", "right", "mi", "l", "mpg_uk", "Vehicle tax and MOT"),
    "GR": ("Greece", "EUR", "left", "km", "l", "l_100km", None),
    "HK": ("Hong Kong", "HKD", "right", "km", "l", "l_100km", None),
    "ID": ("Indonesia", "IDR", "right", "km", "l", "km_l", None),
    "IE": ("Ireland", "EUR", "right", "km", "l", "l_100km", "Motor tax and NCT"),
    "IN": ("India", "INR", "right", "km", "l", "km_l", None),
    "IT": ("Italy", "EUR", "left", "km", "l", "l_100km", None),
    "JP": ("Japan", "JPY", "right", "km", "l", "km_l", "Inspection (shaken)"),
    "KE": ("Kenya", "KES", "right", "km", "l", "km_l", None),
    "KR": ("South Korea", "KRW", "left", "km", "l", "km_l", None),
    "LK": ("Sri Lanka", "LKR", "right", "km", "l", "km_l", "Revenue licence"),
    "MX": ("Mexico", "MXN", "left", "km", "l", "km_l", None),
    "MY": ("Malaysia", "MYR", "right", "km", "l", "l_100km", "Road tax"),
    "NG": ("Nigeria", "NGN", "left", "km", "l", "l_100km", None),
    "NL": ("Netherlands", "EUR", "left", "km", "l", "l_100km", "Inspection (APK)"),
    "NO": ("Norway", "NOK", "left", "km", "l", "l_100km", None),
    "NP": ("Nepal", "NPR", "right", "km", "l", "km_l", None),
    "NZ": ("New Zealand", "NZD", "right", "km", "l", "l_100km", "Rego and WoF"),
    "PH": ("Philippines", "PHP", "left", "km", "l", "km_l", None),
    "PK": ("Pakistan", "PKR", "right", "km", "l", "km_l", None),
    "PL": ("Poland", "PLN", "left", "km", "l", "l_100km", None),
    "PT": ("Portugal", "EUR", "left", "km", "l", "l_100km", None),
    "SE": ("Sweden", "SEK", "left", "km", "l", "l_100km", None),
    "SG": ("Singapore", "SGD", "right", "km", "l", "l_100km", "Road tax"),
    "TH": ("Thailand", "THB", "right", "km", "l", "km_l", None),
    "TR": ("Türkiye", "TRY", "left", "km", "l", "l_100km", None),
    "US": ("United States", "USD", "left", "mi", "gal_us", "mpg_us", "Registration"),
    "VN": ("Vietnam", "VND", "left", "km", "l", "l_100km", None),
    "ZA": ("South Africa", "ZAR", "right", "km", "l", "l_100km", "Licence disc"),
}

CURRENCY_PREFIX = {
    "AUD": "A$", "BRL": "R$", "CAD": "C$", "CNY": "CN¥", "EUR": "€", "GBP": "£", "HKD": "HK$", "INR": "₹",
    "JPY": "¥", "KRW": "₩", "LKR": "Rs ", "MXN": "MX$", "MYR": "RM", "NZD": "NZ$", "NGN": "₦", "NPR": "Rs ",
    "PHP": "₱", "PKR": "Rs ", "SGD": "S$", "THB": "฿", "TRY": "₺", "USD": "$", "VND": "₫", "ZAR": "R",
}

VOLUME_LABEL = {"l": "L", "gal_us": "gal", "gal_uk": "gal", "kwh": "kWh"}


def country_defaults(code: str) -> dict:
    row = COUNTRIES.get((code or "").upper())
    if not row:
        return {}
    name, currency, steering, distance, volume, economy, paperwork = row
    return {"country": code.upper(), "name": name, "currency": currency, "steering": steering,
            "distance": distance, "volume": volume, "economy": economy, "paperwork": paperwork}


def country_list() -> list:
    return [country_defaults(c) for c in sorted(COUNTRIES, key=lambda c: COUNTRIES[c][0])]


def currency_prefix(code) -> str:
    code = (code or "").upper()
    return CURRENCY_PREFIX.get(code, code + " " if code else "")


class Units:
    """What this owner reads and types. `electric` vehicles log kWh and `hours` ones an hour
    meter, whatever the volume and distance settings say."""

    def __init__(self, settings: dict | None = None, electric: bool = False, hours: bool = False):
        s = {**DEFAULTS, **{k: v for k, v in (settings or {}).items() if v}}
        self.distance = "h" if hours else s["distance"] if s["distance"] in DISTANCES else "km"
        self.hours = hours
        self.volume = "kwh" if electric else (s["volume"] if s["volume"] in VOLUMES else "l")
        self.economy_unit = s["economy"] if s["economy"] in ECONOMIES else "l_100km"
        self.electric = electric

    @property
    def meter_name(self) -> str:
        return "Engine hours" if self.hours else "Odometer"

    # --- distance or hours
    def from_base(self, value):
        """Stored km or hours in the owner's unit."""
        return None if value is None else value / KM_PER_MILE if self.distance == "mi" else value

    def to_base(self, value):
        return None if value is None else value * KM_PER_MILE if self.distance == "mi" else value

    def use(self, value, sign=False) -> str:
        if value is None:
            return "–"
        return f"{round(self.from_base(value)):{'+' if sign else ''},} {self.distance}"

    # --- fuel or charge
    def vol(self, litres):
        return None if litres is None else litres / LITRES.get(self.volume, 1.0)

    def to_litres(self, value):
        return None if value is None else value * LITRES.get(self.volume, 1.0)

    def volume_text(self, litres, places=1) -> str:
        return "–" if litres is None else f"{self.vol(litres):,.{places}f} {VOLUME_LABEL[self.volume]}"

    def price(self, per_litre):
        """Price per litre (or kWh) in the owner's volume unit."""
        return None if per_litre is None else per_litre * LITRES.get(self.volume, 1.0)

    # --- consumption, from litres (or kWh) per 100 km
    def economy(self, per_100) -> str:
        if not per_100:
            return "–"
        if self.hours:
            return f"{self.vol(per_100) / 100:.1f} {VOLUME_LABEL[self.volume]}/h"
        if self.electric:
            if self.distance == "mi":
                return f"{100 / per_100 / KM_PER_MILE:.1f} mi/kWh"
            return f"{per_100:.1f} kWh/100 km"
        if self.economy_unit == "km_l":
            return f"{100 / per_100:.1f} km/L"
        if self.economy_unit in ("mpg_us", "mpg_uk"):
            gallon = LITRES["gal_us" if self.economy_unit == "mpg_us" else "gal_uk"]
            return f"{100 / per_100 / KM_PER_MILE * gallon:.1f} mpg"
        return f"{per_100:.1f} L/100 km"
