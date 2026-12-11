import { redirect } from "next/navigation";
import { currentOwner } from "../lib/auth";
import Workspace from "./workspace";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function Page() {
  const owner = await currentOwner();
  if (!owner) redirect("/acceso");
  return <Workspace />;
}
