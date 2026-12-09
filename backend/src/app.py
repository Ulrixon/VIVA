from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from controllers.administration import router as administration_router
from controllers.disagreements import router as disagreements_router
from controllers.double_grading import router as double_grading_router
from controllers.exam_documents import router as exam_documents_router
from controllers.exam_settings import router as exam_settings_router
from controllers.exam_statistics import router as exam_statistics_router
from controllers.exams import router as exams_router
from controllers.feedback import router as feedback_router
from controllers.draft_summary import router as draft_summary_router
from controllers.draft_summary import worker_router as summary_worker_router
from controllers.grade_approval import router as grade_approval_router
from controllers.grade_export import router as grade_export_router
from controllers.grader_agreement import router as grader_agreement_router
from controllers.grading_jobs import router as grading_jobs_router
from controllers.grading_jobs import worker_router as grading_worker_router
from controllers.health import router as health_router
from controllers.summary_review import router as summary_review_router
from controllers.scores import router as scores_router
from controllers.speakers import router as speakers_router
from controllers.student_list import router as student_list_router
from controllers.transcription import router as transcription_router
from controllers.uploads import router as uploads_router
from controllers.submissions import router as submissions_router
from controllers.submission_workspace import router as submission_workspace_router
from core.errors import CodedHTTPException
from controllers.student_exams import router as student_exams_router
from controllers.ta_drift import router as ta_drift_router

app = FastAPI(title="VIVA API")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["https://viva-dev.pages.dev", "http://localhost:5173", "http://127.0.0.1:5173"],
    allow_origin_regex=r"https://pr-[0-9]+\.viva-dev\.pages\.dev",
    allow_methods=["GET", "PUT", "POST"],
    allow_headers=["Authorization", "Content-Type", "X-Filename"],
    allow_credentials=False,
)
app.include_router(exam_settings_router)
app.include_router(exam_documents_router)
app.include_router(student_exams_router)
app.include_router(exams_router)
app.include_router(health_router)
app.include_router(student_list_router)
app.include_router(transcription_router)
app.include_router(uploads_router)
app.include_router(submissions_router)
app.include_router(submission_workspace_router)
app.include_router(feedback_router)
app.include_router(grade_export_router)
app.include_router(grade_approval_router)
app.include_router(double_grading_router)
app.include_router(disagreements_router)
app.include_router(grader_agreement_router)
app.include_router(administration_router)
app.include_router(speakers_router)
app.include_router(summary_review_router)
app.include_router(scores_router)
app.include_router(grading_jobs_router)
app.include_router(grading_worker_router)
app.include_router(draft_summary_router)
app.include_router(summary_worker_router)
app.include_router(ta_drift_router)
app.include_router(exam_statistics_router)


@app.exception_handler(CodedHTTPException)
async def coded_error(request, exc: CodedHTTPException):
    return JSONResponse({"detail": exc.detail, "code": exc.code, **exc.extra}, exc.status_code, headers=exc.headers)
