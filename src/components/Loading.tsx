// Shimmer placeholder shaped like a screen, so loading never feels like a blank page.
export default function Loading({ error }: { error?: string }) {
  if (error) return <div className="empty" role="alert">{error}</div>;
  return <div className="skel" aria-label="Loading" role="status"><i className="h" /><i className="b" /><i /><i style={{ width: '70%' }} /><i className="b" /></div>;
}
