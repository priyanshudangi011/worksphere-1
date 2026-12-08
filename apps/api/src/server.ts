import dotenv from "dotenv";
import { fileURLToPath } from "node:url";
import { validateEnvironment } from "./config/env.js";

dotenv.config({ path: fileURLToPath(new URL("../../../.env", import.meta.url)) });

const { API_PORT: port } = validateEnvironment();
const { app } = await import("./app.js");

app.listen(port, () => {
  console.log(`WorkSphere API listening on port ${port}`);
});
