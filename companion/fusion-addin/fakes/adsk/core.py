# Fake adsk.core: the objects NoemaBridge.py touches, plus the generic Obj/Coll the fake designs are made of.
import threading

RAISE = object()  # a property set to RAISE raises RuntimeError when read, as Fusion does for what does not apply


class Obj:
    """A Fusion object: its properties are the keyword arguments; objectType is `adsk::<ns>::<kind>`."""

    def __init__(self, kind, ns="fusion", **props):
        object.__setattr__(self, "_props", dict(props))
        object.__setattr__(self, "objectType", "adsk::%s::%s" % (ns, kind))
        object.__setattr__(self, "reads", [])

    def __getattr__(self, name):
        props = object.__getattribute__(self, "_props")
        if name not in props:
            raise AttributeError(name)
        v = props[name]
        object.__getattribute__(self, "reads").append(name)
        if v is RAISE:
            raise RuntimeError("%s does not apply" % name)
        return v

    def __setattr__(self, name, value):
        raise AssertionError("the add-in must not write %s (read-only)" % name)


class Coll:
    """A Fusion collection: count and item(i)."""

    def __init__(self, items=()):
        self._items = list(items)

    @property
    def count(self):
        return len(self._items)

    def item(self, index):
        return self._items[index] if 0 <= index < len(self._items) else None


class CustomEventArgs:
    def __init__(self, additional_info=""):
        self.additionalInfo = additional_info


class CustomEventHandler:
    def __init__(self):
        pass

    def notify(self, args):  # pragma: no cover — overridden
        raise NotImplementedError


class CustomEvent:
    def __init__(self, event_id):
        self.eventId = event_id
        self.handlers = []

    def add(self, handler):
        self.handlers.append(handler)
        return True

    def remove(self, handler):
        self.handlers.remove(handler)
        return True


class UserInterface:
    def __init__(self, active_command="SelectCommand"):
        self.activeCommand = active_command


class Application:
    """A fake Application. Events fired from a worker are queued and run by `pump()` on the test's main thread, as Fusion
    runs them on its main thread when it is idle (Application.fireCustomEvent)."""

    _instance = None

    def __init__(self, version="2.0.23456", product=None, document=None, ui=None):
        self.version = version
        self.activeProduct = product
        self.activeDocument = document
        self.userInterface = ui or UserInterface()
        self.events = {}
        self.queue = []
        self.cond = threading.Condition()
        self.logs = []
        self.main_thread = threading.current_thread()

    @classmethod
    def get(cls):
        return cls._instance

    def log(self, message, *args):
        assert threading.current_thread() is self.main_thread, "API called off the main thread"
        self.logs.append(message)

    def registerCustomEvent(self, event_id):
        ev = CustomEvent(event_id)
        self.events[event_id] = ev
        return ev

    def unregisterCustomEvent(self, event_id):
        return self.events.pop(event_id, None) is not None

    def fireCustomEvent(self, event_id, additional_info=""):
        with self.cond:
            if event_id not in self.events:
                return False
            self.queue.append((event_id, additional_info))
            self.cond.notify_all()
        return True

    def pump(self, timeout=5.0):
        """Run one queued event on this (the main) thread; False when none came within `timeout`."""
        with self.cond:
            if not self.queue and not self.cond.wait_for(lambda: self.queue, timeout):
                return False
            event_id, info = self.queue.pop(0)
        for h in list(self.events[event_id].handlers):
            h.notify(CustomEventArgs(info))
        return True
