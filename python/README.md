# Original Python version

Original Python version, kept as is and not maintained. The actively maintained version is the TypeScript + Electron + Svelte app at the repository root (see the main [README.md](../README.md)).

## Setup

From the repository root (requires Python 3.10+):

```sh
python3 -m venv .venv
.venv/bin/pip install -r python/requirements.txt
.venv/bin/playwright install chromium
```

On macOS with Homebrew Python, the CustomTkinter GUI also needs Tk:

```sh
brew install python-tk@3.13   # match your Python version
```

## Run commands

From the repository root:

```sh
# Desktop GUI (CustomTkinter)
.venv/bin/python python/gui.py

# Terminal UI (rich)
.venv/bin/python python/tui.py

# CLI downloader
.venv/bin/python python/cdasia_fetch.py --syllabus syllabi/example-consti-art7-sec16to17.md --dest ~/Downloads/test --only Flores

# Syllabus parser CLI
.venv/bin/python python/syllabus_parser.py syllabi/example-consti-art7-sec16to17.md
```

Browser session data (`python/.cdasia_profile/`) and UI settings (`python/settings.json`) are stored in this directory, while `syllabi/` and `templates/` stay at the repository root.
