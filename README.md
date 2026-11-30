This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Guide application form

Guide applications are submitted only through `POST /api/guide-applications`. The Route Handler runs with the
Node.js runtime and writes to Google Sheets with a restricted service account. Google credentials and the
Cloudflare Turnstile secret remain in server-side environment variables.
Each successful submission appends 25 cells to `Sheet1!A:Y`: 23 application fields followed by a server-generated
Asia/Tokyo timestamp and `new` status. Uploads are limited to one required photo and one optional attachment, 3 MiB
per file and 4 MiB combined. The current IP rate limiter is in-memory per serverless instance; use shared Redis
rate limiting (for example Upstash) if a cross-instance limit is required.

Required environment variables:

- `GOOGLE_SERVICE_ACCOUNT_EMAIL`
- `GOOGLE_PRIVATE_KEY`
- `GOOGLE_SHEET_ID`
- `TURNSTILE_SECRET_KEY`
- `NEXT_PUBLIC_TURNSTILE_SITE_KEY`

Do not add the `NEXT_PUBLIC_` prefix to Google variables, and never commit credentials or a downloaded JSON key.

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
