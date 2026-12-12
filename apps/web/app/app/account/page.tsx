import type { Metadata } from "next";
import Workspace from "../workspace";

export const metadata: Metadata = { title: "Account | Vela" };
export default function AccountPage() { return <Workspace initialView="account" />; }
