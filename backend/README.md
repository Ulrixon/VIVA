# Backend

This folder is reserved for the VIVA API and business rules, planned to run on Cloudflare Workers. It will own authorization checks, exam and submission workflows, upload finalization, and grading/audit validation.

Status: scaffold only. There is no executable API or dependency manifest. The design documents disagree on FastAPI versus Flask, so the framework and Cloudflare Python-runtime compatibility must be resolved before implementation.

The proposed upload contract (`/UploadUrl`, recommended as `POST` pending team confirmation, and upload completion under the working name `POST /UploadMedia`) is in [docs/api/upload-contract.md](../docs/api/upload-contract.md).
