# Browser interface

The same app runs in your browser, from the source code, without installing it. Needs [Node.js](https://nodejs.org/) 24 or newer.

```
git clone https://github.com/druckgott/cactus-canyon-fix-patcher.git
cd cactus-canyon-fix-patcher
npm ci
npm start
```

`npm start` builds the app, starts it on `127.0.0.1` (only this computer can reach it) and opens it in your default browser. `npm start -- --no-open` only prints the address; open it in the browser you want.

The address contains a key behind `#`; without it the page cannot use the app. Only one copy runs at a time: a second `npm start` opens the running one.

Writing an SD card asks for administrator permission for each card: Windows through its prompt, macOS and Linux through a password prompt. On macOS and Linux it has not yet been tried on a real computer.

Stop it with Ctrl+C in the terminal.
