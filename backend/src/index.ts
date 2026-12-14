import "dotenv/config";
import { createApp } from "./app.js";
import { createServer } from "node:http";
import { attachSockets } from "./duel/socket.js";
import { Live } from "./duel/live.js";

const live = new Live();
const app = createApp({}, live.inbox.refresh);
const server = createServer(app);
attachSockets(server, live);
const port = process.env.PORT || 4000;

server.listen(port, () => {
  console.log(`MonkeyDuel API listening on port ${port}`);
});
