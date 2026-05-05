import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import Link from 'next/link';

type Props = {
  source: string;
};

export function ChangelogMarkdown({ source }: Props) {
  return (
    <div className="changelog-md prose prose-neutral dark:prose-invert max-w-none prose-headings:scroll-mt-24 prose-h1:text-2xl prose-h1:border-b prose-h1:pb-3 prose-h1:mt-10 prose-h1:first:mt-0 prose-h2:text-lg prose-h2:mt-8 prose-a:text-primary">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a({ href, children, ...props }) {
            if (!href) {
              return <span {...props}>{children}</span>;
            }
            const external = href.startsWith('http://') || href.startsWith('https://');
            if (external) {
              return (
                <a href={href} target="_blank" rel="noopener noreferrer" {...props}>
                  {children}
                </a>
              );
            }
            return (
              <Link href={href} {...props}>
                {children}
              </Link>
            );
          },
        }}
      >
        {source}
      </ReactMarkdown>
    </div>
  );
}
