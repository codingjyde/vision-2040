import { Link } from "wouter";

interface WordmarkProps {
  href?: string;
}

// The Erwin wordmark. Set in Adobe Garamond Pro with the brief's 0.055em tracking.
export function Wordmark({ href = "/" }: WordmarkProps) {
  return (
    <Link href={href} className="erwin-wordmark" aria-label="Erwin, home">
      Erwin
    </Link>
  );
}
