# Classroom

Use **Add → Classroom** in the library. The file workflow works offline with separate browser profiles. Each reading has one prompt and a roster of display names.

## Teacher

1. Save the reading, then choose it under **Assigned reading**. Check the highlights and notes in **Shared with students**. Creating the class copies those annotations into the assignment.
2. Enter a display name for each student. Choose **Add student**, copy the student's **Join code**, and download the assignment.
3. Give each student their own file and code over separate trusted channels. The files can travel through a shared folder.
4. Open a submission using **Class file**. Read the rubric and write feedback beside each annotation. Choose **Return feedback** and pass the resulting file to that student.

## Student

1. Enter the teacher-issued code and open the assignment using **Class file**. Follow the reading link and add highlights or notes in Gari.
2. Review **My annotations**. Clear **Include** on private items. Rate credibility, relevance and currency from one to three dots, then enter a reason.
3. Choose **Submit work** and give the downloaded file to your teacher. Open the returned file under **Class file**. Use the same browser profile throughout.

## Data and limits

The browser stores course records, secret codes, downloaded work and feedback locally in IndexedDB. Downloads are separate files. Each student has a randomly generated 128-bit code. Files use AES-GCM with a fresh 96-bit nonce. The recipient identifier and file type can be inferred from filenames. Anyone with a code can open or create files for that student. Verify the sender separately. A higher sequence number supersedes the previous exchange, so send one version at a time.

The design minimizes student identifiers to display names and avoids requiring email. The host school controls consent, retention and distribution. A reading URL, prompt, note or display name can contain personal information. Follow school policies for FERPA and COPPA review before using student data. Clear the classroom browser profile and downloaded copies according to your retention policy.

