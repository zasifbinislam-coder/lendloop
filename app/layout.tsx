import { ClerkProvider, Show, SignInButton, UserButton } from "@clerk/nextjs";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { Providers } from "@/components/providers";
import "./globals.css";

export const metadata: Metadata = { title: "LendLoop", description: "Borrow what you need. Lend what you don't." };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <ClerkProvider>
          <Providers>
            <header>
              <Link href="/" className="brand">LendLoop</Link>
              <nav>
                <Show when="signed-in"><Link href="/dashboard">Dashboard</Link><UserButton /></Show>
                <Show when="signed-out"><SignInButton forceRedirectUrl="/dashboard">Sign in</SignInButton></Show>
              </nav>
            </header>
            <main>{children}</main>
          </Providers>
        </ClerkProvider>
      </body>
    </html>
  );
}
