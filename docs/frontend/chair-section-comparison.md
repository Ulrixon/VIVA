# Compare sections · 17.4 and 20.7

Both backlog IDs use the same comparison in a chair’s course results. The dashboard supplies one course and term at a time. Choose a section in each selector. Selecting the other column’s section exchanges the two columns. A course with fewer than two sections has no comparison control.

The component accepts `ChairCourse` from `frontend/src/lib/sectionComparison.ts`. Each authorized section has its own ID, visible label, and criterion aggregates. A shared criterion key aligns averages across sections even if a criterion’s name changes. Zero is a measured average, while null or a missing criterion yields **No data**. Exam-local criterion IDs and coincidentally matching rubric names cannot establish a cross-section identity.

The existing permissions document restricts dashboard statistics to an instructor’s own course. No chair role or cross-section aggregate service is present on this base. Tasks 17.1/17.2 must authorize the requesting chair for *both* sections and supply course/term grouping, shared criterion keys, and averages. Wei-Ju’s 17.3 dashboard can then render `<SectionComparison course={authorizedCourse} />`. A chair’s access must be tested against a section outside their assignment before publishing live aggregates.

To demo the component, open `/previews/sprint5/section-comparison/` on the PR preview or development server. In BIO 325, section 001 shows 0 points in clinical reasoning and section 002 shows 2.75. Section 003 has no result for the same criterion. BIO 420 has one section. These values are review fixtures.
