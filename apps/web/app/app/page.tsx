import type { Metadata } from "next";
import Workspace from "./workspace";

export const metadata: Metadata = { title: "Your companions | Vela" };
export default function AppPage() { return <Workspace />; }
