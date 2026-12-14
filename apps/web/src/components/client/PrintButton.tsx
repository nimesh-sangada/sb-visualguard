"use client";

import { Printer } from "lucide-react";
import { btnClass } from "../ui";

export function PrintButton() {
  return (
    <button className={btnClass("primary")} onClick={() => window.print()}>
      <Printer className="h-4 w-4" /> Print / Save as PDF
    </button>
  );
}
