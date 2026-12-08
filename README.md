# OneHub

OneHub is a React/TypeScript customer application backed by Django REST Framework. It includes customer, approved-provider, and admin workspaces; restaurant ordering; shared catalog listings for shopping, healthcare, roadside services, and travel; customer bookings; notifications; and optional Razorpay payments and S3-compatible media storage.

## Local setup (Windows)

### Backend

1. Use Python 3.13 or a version supported by the installed Django release, and PostgreSQL.
2. Create `backend\.env` from `backend\.env.example` only if you do not already have a local environment file. Do not overwrite an existing file containing credentials.
3. Set `SECRET_KEY`, `DEBUG=True`, and the local PostgreSQL values (`DATABASE_NAME`, `DATABASE_USER`, `DATABASE_PASSWORD`, `DATABASE_HOST`, and `DATABASE_PORT`) in `backend\.env`. Keep real credentials out of Git and chat. The local `.env` must use one `KEY=value` assignment per line; quote values containing special characters or `#`.
4. From the repository root, create and populate a virtual environment:

   ```powershell
   py -3.13 -m venv .venv
   .\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
   ```

5. Apply migrations, create the application roles, and start Django:

   ```powershell
   Set-Location backend
   ..\.venv\Scripts\python.exe manage.py migrate
   ..\.venv\Scripts\python.exe manage.py seed_roles
   ..\.venv\Scripts\python.exe manage.py createsuperuser
   ..\.venv\Scripts\python.exe manage.py grant_admin_role admin@example.com
   ..\.venv\Scripts\python.exe manage.py runserver
   ```

   Replace the example email with the superuser email you created. `grant_admin_role` enables both Django admin access and OneHub admin APIs for that existing account.

6. To seed the optional restaurant demo data, run `manage.py seed_food_demo`. These sample provider accounts have unusable passwords and are for browsing/testing only; onboard an approved provider account for real order fulfilment.

### Frontend

```powershell
Set-Location frontend
npm install
npm run dev
```

By default, the frontend targets `http://127.0.0.1:8000/api`. To change it, set `VITE_API_BASE_URL` in a local `frontend\.env.local` file, for example `VITE_API_BASE_URL=http://127.0.0.1:8000/api`.

## Integrations and secrets

### Razorpay

Online checkout is hidden/disabled until `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` are set on the backend. Start with Razorpay test-mode credentials. Set `RAZORPAY_WEBHOOK_SECRET` to the webhook secret configured in the Razorpay dashboard, then register this backend webhook URL:

```text
https://<your-api-host>/api/orders/payments/razorpay/webhook/
```

Subscribe to the `payment.captured` event. The backend verifies the checkout signature and confirms the captured payment against Razorpay before updating the order. The webhook also covers browser-close/retry cases. Do not enable live payments until test payments, callback verification, and the webhook have been exercised in the deployed environment.

### S3-compatible media storage

Provider document uploads remain on local disk unless `AWS_STORAGE_BUCKET_NAME` is configured. For production, configure a private bucket and set the bucket name, region, and a least-privilege storage identity in the deployment secret manager. The `.env.example` lists supported AWS/S3-compatible variables, including an optional endpoint and custom domain. The local `.env` can be used for development only; never commit bucket credentials.

### Email and database

Email-based account recovery and registration require working SMTP settings. Set `EMAIL_HOST_USER`, `EMAIL_HOST_PASSWORD`, and the sender address in the backend environment. Set `DATABASE_URL` in production; local development can use the separate PostgreSQL variables shown in `.env.example`.

## Provider and customer workflows

- Customers browse only active food venues and available catalog listings from approved providers.
- Approved providers use **Provider workspace → Catalog** to publish products, services, appointments, and travel/stay listings. Use clear categories such as `doctor`, `roadside`, `hotel`, `flight`, `train`, or `bus`; customer service pages use those categories to group listings.
- Food customers choose available size variants and add-ons before checkout. The backend recalculates prices and saves the selected options on each order line for the provider's kitchen.
- Catalog prices are recalculated by the backend when an order is submitted. Every order must be assigned to an active, approved provider, and checkout supports a single provider per order.
- Cash orders notify the assigned provider immediately. Online orders appear in the provider queue only after Razorpay confirms payment. Providers manage acceptance, preparation, delivery, appointment, and booking-request status from **Provider workspace → Orders**.
- Customer bookings and provider orders refresh from the REST API every five seconds while their pages are open. This is near-real-time polling, not a WebSocket/push connection.
- Booking and service orders are requests to the listed OneHub provider, not confirmed bookings with an external airline, hotel, clinic, or roadside network. Direct Swiggy/Zomato dispatch or other external availability and ticket issuance require those partners' APIs, contracts, and credentials; OneHub does not call their private consumer-app APIs.
- Paid orders cannot be cancelled by the customer/provider through the current workflow; use the payment provider's refund process and support procedures.

## Validation

```powershell
Set-Location backend
..\.venv\Scripts\python.exe manage.py check
..\.venv\Scripts\python.exe manage.py makemigrations --check --dry-run
..\.venv\Scripts\python.exe manage.py test

Set-Location ..\frontend
npm run build
npm run lint
```