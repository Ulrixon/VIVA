import './StudentSubmissionGuide.css'

export default function StudentSubmissionGuide({ practiceHref }: { practiceHref: string }) {
  return <section className="submission-guide" aria-labelledby="submission-guide-title">
    <div className="submission-guide__header">
      <h2 id="submission-guide-title">How to submit an exam</h2>
      <a href={practiceHref}>Try a practice submission</a>
    </div>
    <ol>
      <li><strong>Open your exam</strong><p>Select <b>Open exam</b> and read the questions. Choose one video for the whole exam or a separate video for each question.</p></li>
      <li><strong>Upload your files</strong><p>In <b>Upload and submit</b>, use your recordings or choose video files. Add your PDF report and select <b>Upload files</b>.</p></li>
      <li><strong>Confirm your answers</strong><p>Preview your files, tick the review box and choose <b>Submit answers</b>. Look for <b>Submitted</b> as your receipt.</p></li>
    </ol>
  </section>
}
