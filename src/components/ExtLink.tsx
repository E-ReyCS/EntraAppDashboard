import { ExternalLink } from 'lucide-react';
import type { ReactNode } from 'react';

export function ExtLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      className="inline-flex items-center gap-1 text-blue-600 hover:underline dark:text-blue-400"
    >
      {children} <ExternalLink className="size-3" aria-hidden />
    </a>
  );
}
