# Set up OpenGarage, step by step

For Windows, Mac and Linux. You don't need to know how to program. If you have an AI app that can work on your computer, it can do all of this for you: use [the prompt in the README](../README.md#set-it-up-with-your-ai).

You will type a few commands into a **terminal**, a window where you type instead of click.

![How to open a terminal on Windows, Mac and Linux](images/open-terminal.svg)

## 1. Get Python

OpenGarage needs Python 3.10 or newer. Check what you have:

| | Type this |
|---|---|
| Windows | `python --version` |
| Mac, Linux | `python3 --version` |

If it says 3.10 or higher, go to step 2. If not:

- **Windows**: install [Python install manager](https://apps.microsoft.com/detail/9NQ7512CXL7T) from the Microsoft Store, or type `winget install 9NQ7512CXL7T -e --accept-package-agreements`. Then close the terminal, open it again and type `python --version`.
- **Mac**: download the installer from [python.org](https://www.python.org/downloads/macos/), open it and follow the steps. Leave the Python that came with the Mac alone.
- **Linux**: use your system's package manager, for example `sudo apt install python3`.

## 2. Get OpenGarage

1. [Download the zip file](https://github.com/leafmonkeylabs/opengarage/archive/refs/heads/main.zip) and unpack it.
2. Rename the folder from `opengarage-main` to `opengarage`.
3. Move it to your home folder: the one with your name on it, which also holds Documents and Downloads.

Keep it there. Your records go in the `data` folder inside it, and your AI app will look for it in that place.

If you use git, `git clone https://github.com/leafmonkeylabs/opengarage.git` in your home folder does the same.

## 3. Start it

**Windows**

```
cd $HOME\opengarage
python opengarage serve
```

**Mac and Linux**

```
cd ~/opengarage
python3 opengarage serve
```

Leave that window open and go to **http://127.0.0.1:3190** in your browser. You should see this:

![The first page: choose what kind of vehicle you have](images/welcome.png)

Choose your vehicle and fill in what you know. You can add the rest later.

To stop it, press Ctrl and C in the terminal, or close the window. To use it again, repeat this step. Nobody else can reach the page, so there is no password.

## 4. Connect your AI

See [Connect your AI](connect-ai.md).

## Back up and update

- **Back up**: copy the `data` folder somewhere safe. It holds everything you entered.
- **Update**: stop OpenGarage, back up `data`, then download the new zip. Move your `data` folder into the new `opengarage` folder and put that where the old one was. With git, type `git pull`.

## If something goes wrong

| What you see | What to do |
|---|---|
| `python` or `python3` is not found | Close the terminal and open it again. On Windows, also try `py` instead of `python`. |
| Python opens the Microsoft Store | Python isn't installed yet. Do step 1. |
| "No such file or directory" | You are not in the right folder. Type the `cd` line again, and check the folder is called `opengarage`. |
| "Port 3190 is already in use" | It is already running, perhaps in another window. Open the page. If another program uses the number, add `--port 3191` and open that address. |
| The page doesn't open | Check that the terminal window is still open and shows no error. |

Still stuck? [Open an issue](https://github.com/leafmonkeylabs/opengarage/issues) and paste the message you got. Leave out your number plate and other private details.
