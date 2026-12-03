# PRV Bath Fittings: Dealer Ordering & Operations Platform

Live demo: https://prv-app.vercel.app

A business platform for a bath-fittings manufacturer: public product pages,
dealer ordering workflows and internal operations.

![CI](https://github.com/Mayur-web03/prv/actions/workflows/ci.yml/badge.svg)

## Features
- Public product catalogue
- Dealer ordering via typed input, voice input and image capture
- OCR (Google Cloud Vision) extracts order lines from images; editable before submit
- Role-based access (dealer, staff, admin)
- Order lifecycle: created -> reviewed -> approved -> clarification -> dispatched -> delivered
- Audit history for every order status change

## Tech stack
React, Vite, Node.js, Neon PostgreSQL, Google Cloud Vision, Vercel

## Project structure
- `src/`: React frontend
- `api/`: backend API routes
- `db/`: schema and migrations
- `shared/`: code shared between frontend and backend

## Getting started
1. Clone: `git clone https://github.com/Mayur-web03/prv.git`
2. Install: `npm install`
3. Copy `.env.example` to `.env` and fill in values
4. Run: `npm run dev`

## Environment variables
| Name | Purpose |
|------|---------|
| DATABASE_URL | Neon PostgreSQL connection string |
| GOOGLE_APPLICATION_CREDENTIALS | Google Cloud Vision credentials |
| JWT_SECRET | Auth token signing |

(Adjust to your real variable names. Never commit real secrets.)

## Testing
`npm test` runs the API checks (authentication, permissions, order workflows).

## Roles and permissions
Describe what dealer, staff and admin can each do.

## Order lifecycle
Short description or diagram of status transitions.
