import { Suspense } from "react";
import { connection } from "next/server";
import { Solo } from "@/solo/solo";

async function Practice() {
  await connection();
  return <Solo seed={crypto.getRandomValues(new Uint32Array(1))[0]} />;
}

export default function Home() {
  return <Suspense fallback={<main />}><Practice /></Suspense>;
}
