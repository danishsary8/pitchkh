"use client";

import { Button } from "@/components/ui/button";

export function ReloadButton({ label, href = "/" }: { label: string; href?: string }) {
  return (
    <Button asChild>
      <a
        href={href}
        onClick={(e) => {
          e.preventDefault();
          window.location.reload();
        }}
      >
        {label}
      </a>
    </Button>
  );
}
