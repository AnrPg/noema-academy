# A fake `adsk` package for the NoemaBridge tests: only what the add-in uses, with the enum values of Autodesk's API reference
# (links in ../../README.md). Put companion/fusion-addin/fakes on sys.path before importing NoemaBridge or snapshot.
from . import core, fusion


def autoTerminate(value):
    return None
