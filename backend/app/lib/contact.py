"""Normalizing and checking email addresses and Nepal mobile numbers."""

import re

NEPAL_MOBILE = re.compile(r"^9[78]\d{8}$")
EMAIL = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")


def normalize_email(email: str) -> str:
    return email.strip().lower()


def normalize_phone(phone: str) -> str:
    """Keep digits only and drop a leading +977 / 977 country code."""
    digits = re.sub(r"\D", "", phone)
    return digits[3:] if len(digits) == 13 and digits.startswith("977") else digits


def check_email(value: str) -> str:
    value = normalize_email(value)
    if len(value) > 254 or not EMAIL.match(value):
        raise ValueError("Enter a valid email address.")
    return value


def check_phone(value: str) -> str:
    value = normalize_phone(value)
    if not NEPAL_MOBILE.match(value):
        raise ValueError("Enter a 10-digit mobile number starting with 98 or 97.")
    return value
