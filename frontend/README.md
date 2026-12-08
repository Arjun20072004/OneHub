# OneHub frontend

The frontend is a React 19, TypeScript, and Vite application.

## Development

```powershell
npm install
npm run dev
```

By default, API requests target `http://127.0.0.1:8000/api`. Override this with `VITE_API_BASE_URL` in a local `.env.local` file.

## Validation and production build

```powershell
npm run lint
npm run build
npm run preview
```

The customer routes are under `/customer`, approved-provider routes under `/provider`, and administrator routes under `/admin`. The frontend never stores payment credentials: Razorpay is initialized and verified by the backend.
