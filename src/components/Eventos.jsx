"use client";
import { useEffect } from "react";
import { iniciarEventos } from "@/features/painel/eventos";

export default function Eventos() {
  useEffect(() => { iniciarEventos(); }, []);
  return null;
}
