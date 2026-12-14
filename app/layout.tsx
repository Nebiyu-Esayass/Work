export const metadata = {
  title: "Canada Work Opportunity Demo",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="am">
      <body>{children}</body>
    </html>
  );
}
