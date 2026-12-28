// These pages are the same for every id (the data loads on the phone), so let
// Next build each one once and send it ahead of the tap. Without this, every
// tap waited for the server before anything on screen changed.
export const dynamicParams = true;
export function generateStaticParams(): { id: string }[] { return []; }

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
