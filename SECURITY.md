# Security

## Report a problem

Please don't open a public issue. Use **Security → Report a vulnerability** on the project's page. Say what you found, how to repeat it, and what someone could do with it. Leave out real plates, VINs and records.

Fixes are made for the newest version only.

## How it protects you

**Your garage**

- Without a login the server listens on your own computer only, answers only to local names, and refuses to start on any other address.
- With a login, every page of data needs a session or token. Passwords are stored as salted PBKDF2 hashes, sessions are signed, and repeated wrong guesses are blocked for 15 minutes.
- Changes need a header other websites can't send.
- A vehicle's documents open only under that vehicle's own address. Ids and file names from outside are checked before they reach a path, a key or an address.
- A connected AI assistant can't remove a vehicle or replace the whole garage. A removed vehicle's files go to a trash folder.
- Commands sent to a server, by the remote command line or an AI assistant, can't read or write files on it.

**Packs from other people**

- A pack is data. Only a fixed list of file names is accepted, and nothing in it is ever run.
- Zips are read in memory. Paths that leave the folder, links, encrypted files and oversized files are refused.
- Raw HTML and links other than `http(s)` are refused by the validator, dropped again when shown, and blocked a third time by the page's Content Security Policy.
- A registry must use HTTPS. Private addresses, redirects to other hosts and files that don't match their checksum are refused.
- Publishing makes a file on your computer. It never uploads anything.

The tests for these are in `tests/test_security.py`, `tests/test_vehicles.py` and `tests/test_web.py`.

## What it can't do

- The checksum in a registry shows that a download is intact, not that its author is honest. Use a registry you trust.
- A valid pack can still be wrong. Check service data against your handbook.
- The check for personal details is a helper. Read what you publish.
- An AI assistant you connect can read and change your garage. Text in documents and packs could try to mislead it.
- Data in `data/` is not encrypted. Protect the computer and its backups.

## If you host it

Use HTTPS, a long password, and keep `OPENGARAGE_SECRET` private: anyone who has it can sign in. Changing it signs everyone out. On Vercel, make the Blob store private.
