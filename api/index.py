"""Vercel entry point: every dynamic route (see vercel.json rewrites) lands here."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from garage.server import Handler  # noqa: E402


class handler(Handler):  # Vercel's Python runtime looks for a BaseHTTPRequestHandler named `handler`
    pass
