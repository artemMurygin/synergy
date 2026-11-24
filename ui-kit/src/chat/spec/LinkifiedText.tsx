import { HighlightedSpan } from '../HighlightedText'
import { splitLinks } from './links'

/** Text where http(s) addresses are links (new tab, noopener); the rest is plain text, HTML is never interpreted. */
export function LinkifiedText({ text }: { text: string }) {
  return (
    <>
      {splitLinks(text).map((part, index) =>
        part.kind === 'link' && part.href !== undefined ? (
          <a
            key={index}
            href={part.href}
            target="_blank"
            rel="noopener noreferrer"
            title={part.href}
            className="text-info underline break-all"
          >
            {part.label}
          </a>
        ) : (
          <HighlightedSpan key={index} text={part.value} />
        ),
      )}
    </>
  )
}
