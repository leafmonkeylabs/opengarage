# Connect your AI

Once connected, you can say "log an oil change at 48,200", "what is due this month?", "show me where the cabin filter is" or "find darker wheels that fit and show them on my car" in your AI app. It reads and updates your garage through MCP, a standard way for AI apps to use other programs.

There are two ways, depending on where your AI runs:

![An AI app on your computer starts OpenGarage itself. An AI website needs a garage on the internet.](images/how-it-connects.svg)

| Your AI | Way |
|---|---|
| [Claude Desktop](#claude-desktop), [Claude Code](#claude-code), [Codex](#codex), [Cursor](#cursor), [Gemini CLI](#gemini-cli), [VS Code](#vs-code), [LM Studio](#lm-studio-ai-that-runs-on-your-own-computer) or [another app](#another-app) | **A**: on your computer |
| [Claude on the web or phone](#claude-on-the-web-or-phone), [ChatGPT](#chatgpt), [the Gemini app](#the-gemini-app) | **B**: needs a hosted garage |

**Privacy.** What the AI reads from your garage is sent to the company that runs it, like anything you type to it. An AI that runs on your own computer, as in LM Studio, keeps it there. The AI can change your records too, so read what it is about to do when it asks.

## A. An AI app on your computer

First [set up OpenGarage](setup.md) and add your vehicle. Then open a terminal, go to the folder and run `connect` with the name of your app. On Windows:

```
cd $HOME\opengarage
python opengarage connect claude-desktop --write
```

On Mac and Linux:

```
cd ~/opengarage
python3 opengarage connect claude-desktop --write
```

`connect` on its own lists the apps. `--write` adds OpenGarage to the app's settings; your other settings stay, and the old file is kept as a copy. Leave `--write` out to see the lines and add them yourself.

There is no address and no password in this way. The app starts OpenGarage by itself when it needs it. You only need `serve` running to look at the pages, or to watch the 3D view turn when the AI points something out.

If you move the `opengarage` folder, run `connect` again.

### Claude Desktop

Run `connect claude-desktop --write`, then check it:

![Restart Claude, click plus, choose Connectors, and opengarage is in the list](images/claude-desktop-check.svg)

Not in the list? In Claude, open **Settings…**, then **Developer**, then **Edit Config**. That opens the folder with the right file. Run `connect claude-desktop` without `--write`, and put the lines it prints in that file. ([Claude's own guide](https://modelcontextprotocol.io/docs/develop/connect-local-servers))

### Claude Code

Run `connect claude-code`. It prints one line starting with `claude mcp add`. Copy that line, paste it in the terminal and press Enter. `claude mcp list` should then show opengarage as connected.

### Codex

Run `connect codex`, then copy and run the line it prints, which starts with `codex mcp add`. `codex mcp list` should show it. ([Codex's guide](https://learn.chatgpt.com/docs/extend/mcp))

### Cursor

Run `connect cursor --write` and restart Cursor.

### Gemini CLI

Run `connect gemini-cli --write` and start Gemini CLI again. Type `/mcp` to see it. ([Gemini CLI's guide](https://geminicli.com/docs/tools/mcp-server/))

### VS Code

Run `connect vscode --write` and restart VS Code. If it isn't there, open the Command Palette, choose **MCP: Add Server**, then **Command (stdio)**, and enter the command that `connect vscode` prints. ([VS Code's guide](https://code.visualstudio.com/docs/copilot/customization/mcp-servers))

### LM Studio: AI that runs on your own computer

Run `connect other` and copy what it prints. In LM Studio, open the **Program** tab on the right, choose **Install**, then **Edit mcp.json**, and paste it. If the file already lists other servers, add only the `"opengarage"` part inside `"mcpServers"`. Pick a model that can use tools. ([LM Studio's guide](https://lmstudio.ai/docs/app/mcp))

### Another app

Most apps with MCP take the lines from `connect other`. If yours has a form instead, choose "command" or "stdio" and copy in the `command` and the two `args`.

Some apps take a web address instead. While `serve` is running, use `http://127.0.0.1:3190/mcp`, with no password.

## B. An AI website or phone app

These run on the company's servers, so they can't reach a garage that is only on your computer. You need a garage on the internet, with a login and an https address. [Docker](../README.md#host-it-with-docker) and [Vercel](../README.md#host-it-on-vercel) are both described in the README. This takes more know-how than way A.

**1. Copy the address.** Sign in to your garage, open **Vehicle** and scroll to **Sign-in & AI agents**.

![The Sign-in and AI agents box, with the address ending in /mcp](images/connect-address.png)

**2. Add it to your AI.** The steps for each are below. They all ask for about the same:

![The form asks for a name, the address and how to sign in: choose OAuth](images/add-connector.svg)

**3. Allow it.** Your own garage opens. Check that the address in the browser is yours, sign in, and press **Allow**. Never type this password into the chat.

![Your garage asks whether the app may connect](images/connect-allow.png)

To disconnect an app later, press **Revoke** in the same box as in step 1.

### Claude on the web or phone

On claude.ai, open the connectors page, then **+ Add**, **Add custom connector**. Paste the address, choose **OAuth** and **Add**. It then works in the phone app too. The free plan allows one custom connector. On Team and Enterprise, an owner has to add it. ([Claude's guide](https://support.claude.com/en/articles/11175166))

### ChatGPT

On the ChatGPT website, open [Plugins](https://chatgpt.com/plugins), press **+** and choose **Add custom MCP server**. Enter a name and the address, choose **OAuth**, and create it. In a new chat, type `@` and pick it.

Which plans allow this, and whether the AI may change records or only read them, depends on your plan and has been changing. Check [OpenAI's page](https://help.openai.com/en/articles/12584461) first. If your plan doesn't have it, use [Codex](#codex) on your computer.

### The Gemini app

On gemini.google.com on a computer, open **Settings**, then **Connected Apps** (it may be under **Personal Intelligence**). Under **Custom apps**, choose **Add a custom app** and paste the address. At the time of writing it is for adults in the United States, in English, with a personal Google account and History switched on. ([Google's page](https://support.google.com/gemini/answer/17209137)) Anywhere else, use [Gemini CLI](#gemini-cli).

### With a token

For an app that asks for a token or an `Authorization` header: press **New token** in the box from step 1, and give the app `Authorization: Bearer` followed by the token. Treat a token like a password.

### Use a hosted garage from an app on your computer

Run `login https://your-garage.example` once, then `connect` as in way A. The app then uses the hosted garage.

## If something goes wrong

| What you see | What to do |
|---|---|
| opengarage isn't in the app | Quit the app completely, not only its window, and open it again. |
| The app says it failed to start | Run `connect` again: it writes the full paths, which change if you move the folder or update Python. |
| It asks which vehicle | You have several. Name the one you mean. |
| The 3D view doesn't move | Start `serve` and keep that vehicle's **Garage** or **Mods** page open. |
| A website can't connect | The address must start with `https://`, end with `/mcp`, and open from a phone that is not on your Wi-Fi. |

Checked in December 2026. Only Claude Code and Codex were connected for real; the other steps follow each maker's own guide, linked above. AI apps change their menus often: if a step is out of date, please [tell us](https://github.com/leafmonkeylabs/opengarage/issues) or fix this page.
