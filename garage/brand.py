"""The app's name, in one place. Rename the project by changing NAME here.

The web app, the manifest, the login page, calendar feed, MCP server and CLI all read these.
"""
import os

NAME = "OpenGarage"           # full display name
SHORT = "OpenGarage"          # home-screen label and other tight spots
CLI = "python opengarage" if os.name == "nt" else "./opengarage"     # how the command is written in hints
SLUG = "opengarage"           # config folder, calendar ids, MCP server name
VERSION = "0.1.0"
TAGLINE = "Service history, issues, costs and a 3D map of your vehicle"
