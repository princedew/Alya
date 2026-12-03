import express from "express";

const app = express();
app.use(express.json());
app.get("/health", (_req, res) => res.json({ status: "ok" }));
const port = Number(process.env.SERVER_PORT ?? 4000);
app.listen(port, () => console.log(`Server listening on ${port}`));
