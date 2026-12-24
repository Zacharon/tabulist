/** schema.org facts for search engines. They repeat what the page says and add nothing to it. */
export function JsonLd({ data }: { data: Record<string, unknown> }) {
  // `<` could close the tag early, and names come from outside sources.
  const json = JSON.stringify({ '@context': 'https://schema.org', ...data }).replaceAll(
    '<',
    '\\u003c',
  );
  // biome-ignore lint/security/noDangerouslySetInnerHtml: serialized and escaped above.
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json }} />;
}
