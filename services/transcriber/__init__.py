"""Load the speech models only when requested."""
from importlib import import_module

_MODULES = {
    "TranscriptionEngine": "engine",
    "AudioPreprocessor": "preprocessor",
    "SpeakerDiarizer": "diarizer",
    "Postprocessor": "postprocessor",
}
__all__ = list(_MODULES)


def __getattr__(name):
    if name not in _MODULES:
        raise AttributeError(name)
    value = getattr(import_module(f".{_MODULES[name]}", __name__), name)
    globals()[name] = value
    return value
