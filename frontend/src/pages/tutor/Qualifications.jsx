import { Fragment, useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BookOpen,
  CheckCircle2,
  FileText,
  GraduationCap,
  Plus,
  Trash2,
} from 'lucide-react';
import TutorLayout from '../../layouts/TutorLayout.jsx';
import { api, errorMessage } from '../../services/api.js';
import { getSavedCurrentLocation } from '../../services/location.js';

function Qualifications({ embedded = false, profileReady = false, registerApplicationSubmit }) {
  const navigate = useNavigate();
  const [profileExists, setProfileExists] = useState(false);
  const [profileComplete, setProfileComplete] = useState(false);
  const [qualifications, setQualifications] = useState([]);
  const [identityDocument, setIdentityDocument] = useState(null);
  const [subjects, setSubjects] = useState([]);
  const [selectedSubjectIds, setSelectedSubjectIds] = useState([]);
  const [subjectTopics, setSubjectTopics] = useState({});
  const [applicationStatus, setApplicationStatus] = useState('DRAFT');
  const [interview, setInterview] = useState(null);
  const [form, setForm] = useState({ title: '', institution: '', year: '', subject: '' });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingQualificationId, setUploadingQualificationId] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    Promise.all([
      api.get('/tutors/profile'),
      api.get('/catalogue/subjects'),
    ])
      .then(([profileResponse, subjectResponse]) => {
        if (!active) return;
        const tutor = profileResponse.data.profile;
        setProfileExists(Boolean(tutor));
        setProfileComplete(Boolean(
          tutor?.bio?.trim() &&
          tutor.bio.trim().length >= 30 &&
          tutor.userId?.name?.trim().length >= 2 &&
          /^[6-9]\d{9}$/.test(tutor.userId?.phone || '') &&
          tutor.location?.city?.trim() &&
          tutor.experienceYears >= 0 &&
          tutor.teachingModes?.length
        ));
        setQualifications(tutor?.qualifications || []);
        setIdentityDocument(tutor?.identityDocument || null);
        setSubjects(subjectResponse.data.subjects);
        const activeSubjectIds = new Set(subjectResponse.data.subjects.map((subject) => subject._id));
        setSelectedSubjectIds((tutor?.expertise || [])
          .map((item) => String(item.subjectId?._id || item.subjectId))
          .filter((subjectId) => activeSubjectIds.has(subjectId)));
        setSubjectTopics(Object.fromEntries((tutor?.expertise || []).map((item) => [
          String(item.subjectId?._id || item.subjectId),
          [
            ...(item.topicIds || []).map((topic) => topic.name),
            ...(item.customTopics || []),
          ].join(', '),
        ])));
        setApplicationStatus(tutor?.applicationStatus || (
          tutor?.verificationStatus === 'APPROVED'
            ? 'APPROVED'
            : tutor?.verificationStatus === 'REJECTED'
              ? 'REJECTED'
              : 'DRAFT'
        ));
        setInterview(tutor?.interview || null);
      })
      .catch((requestError) => {
        if (active) setError(errorMessage(requestError, 'Unable to load your qualifications.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  const addQualification = async (qualification) => {
    setSaving(true);
    setError('');
    try {
      const { data } = await api.post('/tutors/profile/qualifications', qualification);
      setQualifications((current) => [...current, data.qualification]);
      setMessage('Qualification added. Upload its supporting document before submitting your application.');
      return true;
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to save your qualifications.'));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleQualificationSubjectChange = async (qualificationId, subject) => {
    setSaving(true);
    setError('');
    try {
      const { data } = await api.patch(
        `/tutors/profile/qualifications/${qualificationId}`,
        { subject }
      );
      setQualifications((current) => current.map((item) =>
        String(item._id) === String(qualificationId) ? data.qualification : item
      ));
      setMessage('Qualification subject saved.');
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to link this qualification to the subject.'));
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (event) => {
    event?.preventDefault?.();
    const passingYear = Number(form.year);
    if (
      !form.title.trim() ||
      !form.institution.trim() ||
      !form.subject.trim() ||
      !Number.isInteger(passingYear) ||
      passingYear < 1950 ||
      passingYear > new Date().getFullYear()
    ) {
      setError('Enter the qualification, institution or board, subject, and a valid passing year.');
      return;
    }
    if (await addQualification({
      title: form.title.trim(),
      institution: form.institution.trim(),
      year: Number(form.year),
      subject: form.subject.trim(),
    })) {
      setForm({ title: '', institution: '', year: '', subject: selectedSubjects[0]?.name || '' });
    }
  };

  const handleDelete = (id) => {
    setSaving(true);
    setError('');
    api.delete(`/tutors/profile/qualifications/${id}`)
      .then(() => {
        setQualifications((current) =>
          current.filter((item) => String(item._id) !== String(id))
        );
        setMessage('Qualification removed.');
      })
      .catch((requestError) => {
        setError(errorMessage(requestError, 'Unable to remove the qualification.'));
      })
      .finally(() => setSaving(false));
  };

  const applicationLocked = applicationStatus !== 'DRAFT';
  const selectedSubjects = subjects.filter((subject) => selectedSubjectIds.includes(subject._id));
  const allDocumentsUploaded = qualifications.length > 0 &&
    qualifications.every((qualification) => qualification.hasDocument) &&
    identityDocument?.hasDocument;

  const handleApplicationSubmit = useCallback(async () => {
    const hasTopics = selectedSubjectIds.length > 0 &&
      selectedSubjectIds.every((id) =>
        (subjectTopics[id] || '').split(',').some((topic) => topic.trim())
      );
    if (!hasTopics) {
      setError('Select at least one subject and add a teaching topic for it.');
      return;
    }
    const qualificationSubjectsMatch = qualifications.length > 0 &&
      qualifications.every((qualification) =>
        qualification.subject &&
        selectedSubjects.some((subject) => subject.name === qualification.subject)
      );
    if (!qualificationSubjectsMatch) {
      setError('Link every qualification to one of the subjects you selected.');
      return;
    }
    if (!allDocumentsUploaded) {
      setError('Upload your government ID and a supporting document for every qualification before submitting.');
      return;
    }

    setSaving(true);
    setError('');
    setMessage('');
    try {
      const currentLocation = getSavedCurrentLocation();
      const { data } = await api.post('/tutors/profile/application', {
        expertise: selectedSubjectIds.map((subjectId) => ({
          subjectId,
          customTopics: (subjectTopics[subjectId] || '')
            .split(',')
            .map((topic) => topic.trim())
            .filter(Boolean),
        })),
        ...(currentLocation ? { serviceAreaLocation: currentLocation } : {}),
      });
      setApplicationStatus(data.applicationStatus);
      setMessage('Your tutor application has been submitted for admin review.');
      if (embedded) navigate('/tutor/dashboard', { replace: true });
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to submit your tutor application.'));
    } finally {
      setSaving(false);
    }
  }, [selectedSubjectIds, subjectTopics, selectedSubjects, qualifications, allDocumentsUploaded, embedded, navigate]);

  useEffect(() => {
    if (!embedded || !registerApplicationSubmit) return undefined;
    registerApplicationSubmit(handleApplicationSubmit);
    return () => registerApplicationSubmit(null);
  }, [embedded, registerApplicationSubmit, handleApplicationSubmit]);
  const detailsReady = profileReady || (profileExists && profileComplete);
  const Layout = embedded ? Fragment : TutorLayout;

  const handleDocumentUpload = async (qualificationId, event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!['application/pdf', 'image/jpeg', 'image/png'].includes(file.type)) {
      setError('Choose a PDF, JPG, or PNG document.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('The document must be 5 MB or smaller.');
      return;
    }

    const formData = new FormData();
    formData.append('document', file);
    setUploadingQualificationId(String(qualificationId));
    setError('');
    setMessage('');
    try {
      const { data } = await api.post(
        `/tutors/profile/qualifications/${qualificationId}/document`,
        formData,
        { headers: { 'Content-Type': 'multipart/form-data' } }
      );
      setQualifications((current) =>
        current.map((item) => String(item._id) === String(qualificationId)
          ? data.qualification
          : item)
      );
      setMessage('Qualification document uploaded securely.');
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to upload the document.'));
    } finally {
      setUploadingQualificationId('');
    }
  };

  const handleDocumentRemove = async (qualificationId) => {
    setUploadingQualificationId(String(qualificationId));
    setError('');
    setMessage('');
    try {
      const { data } = await api.delete(
        `/tutors/profile/qualifications/${qualificationId}/document`
      );
      setQualifications((current) =>
        current.map((item) => String(item._id) === String(qualificationId)
          ? data.qualification
          : item)
      );
      setMessage('Qualification document removed.');
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to remove the document.'));
    } finally {
      setUploadingQualificationId('');
    }
  };

  const handleIdentityDocumentUpload = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!['application/pdf', 'image/jpeg', 'image/png'].includes(file.type)) {
      setError('Choose a PDF, JPG, or PNG identity document.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('The identity document must be 5 MB or smaller.');
      return;
    }

    const formData = new FormData();
    formData.append('document', file);
    setUploadingQualificationId('identity');
    setError('');
    setMessage('');
    try {
      const { data } = await api.post(
        '/tutors/profile/identity-document',
        formData,
        { headers: { 'Content-Type': 'multipart/form-data' } }
      );
      setIdentityDocument(data.identityDocument);
      setMessage('Identity document uploaded securely.');
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to upload the identity document.'));
    } finally {
      setUploadingQualificationId('');
    }
  };

  const handleIdentityDocumentRemove = async () => {
    setUploadingQualificationId('identity');
    setError('');
    setMessage('');
    try {
      const { data } = await api.delete('/tutors/profile/identity-document');
      setIdentityDocument(data.identityDocument);
      setMessage('Identity document removed.');
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to remove the identity document.'));
    } finally {
      setUploadingQualificationId('');
    }
  };

  return (
    <Layout>
      <div className={embedded ? "qualification-page qualification-page-embedded" : "qualification-page"}>
        {!embedded && (
          <div className="qualification-header">
            <div>
              <span className="qualification-eyebrow">TUTOR CREDENTIALS</span>
              <h1>Teaching application</h1>
              <p>Complete the sections below in order. Your documents stay private and are reviewed by the TutorRush team.</p>
            </div>
            <div className="qualification-header-icon"><GraduationCap size={36} /></div>
          </div>
        )}

        {loading && <div role="status">Loading your application sections...</div>}
        {error && <div className="qualification-message" role="alert">{error}</div>}
        {message && <div className="qualification-message" role="status">{message}</div>}

        {!loading && !detailsReady && (
          <section className="qualification-info qualification-step-card">
            <div className="qualification-card-heading">
              <div className="qualification-heading-icon"><CheckCircle2 size={20} /></div>
              <div>
                <h2>Save your profile details to unlock the application</h2>
                <p>All application sections stay visible below in the same order. Save your personal and professional details above to enable subject selection and secure document uploads.</p>
              </div>
            </div>
          </section>
        )}
        {!loading && (
          <>
            <section className={`qualification-application-status status-${applicationStatus.toLowerCase()}`} aria-live="polite">
              <strong>{applicationStatus === 'DRAFT' ? 'Application checklist' : `Application status: ${applicationStatus.replaceAll('_', ' ')}`}</strong>
              {applicationStatus === 'DRAFT' && <span>Complete your teaching subjects, add at least one subject-related qualification with its document, and upload one government-issued ID. You must complete both document types before submitting.</span>}
              {applicationStatus === 'SUBMITTED' && <span>Your application is with the TutorRush team. Your teaching subjects and documents are locked while it is under review.</span>}
              {applicationStatus === 'INTERVIEW_SCHEDULED' && interview?.scheduledAt && (
                <span>Online interview: {new Date(interview.scheduledAt).toLocaleString()} · <a href={interview.meetingUrl} target="_blank" rel="noreferrer">Join interview</a></span>
              )}
              {applicationStatus === 'INTERVIEW_COMPLETED' && <span>Your interview is complete. The team will send you a final application decision.</span>}
              {applicationStatus === 'APPROVED' && <span>Your tutor application is approved and your tutor profile is active.</span>}
              {applicationStatus === 'REJECTED' && <span>This application received a final rejection and cannot be resubmitted.</span>}
            </section>

            <section className="qualification-form-card qualification-step-card">
              <div className="qualification-card-heading">
                <div className="qualification-heading-icon"><BookOpen size={20} /></div>
                <div>
                  <span className="qualification-eyebrow">STEP 1</span>
                  <h2>What do you want to teach?</h2>
                  <p>Select your subjects and list the topics you can confidently teach.</p>
                </div>
              </div>
              {subjects.length ? (
                <div className="tutor-subject-options qualification-subject-options">
                  {subjects.map((subject) => (
                    <div className="qualification-subject-application" key={subject._id}>
                      <label className="tutor-subject-option">
                        <input
                          type="checkbox"
                          checked={selectedSubjectIds.includes(subject._id)}
                          onChange={() => setSelectedSubjectIds((current) =>
                            current.includes(subject._id)
                              ? current.filter((id) => id !== subject._id)
                              : [...current, subject._id]
                          )}
                          disabled={applicationLocked || !detailsReady}
                        />
                        <span>{subject.name}</span>
                      </label>
                      {selectedSubjectIds.includes(subject._id) && (
                        <input
                          className="qualification-subject-topics"
                          value={subjectTopics[subject._id] || ''}
                          onChange={(event) => setSubjectTopics((current) => ({
                            ...current,
                            [subject._id]: event.target.value,
                          }))}
                          placeholder="Topics you can teach (separate with commas)"
                          aria-label={`Topics you teach in ${subject.name}`}
                          disabled={applicationLocked || !detailsReady}
                        />
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p role="status">There are no active catalogue subjects to apply for.</p>
              )}
              <p className="qualification-application-help">Choose the subjects first. You will link each qualification to one of the subjects you selected below.</p>
            </section>

            <section className="qualification-form-card qualification-step-card">
              <div className="qualification-card-heading">
                <div className="qualification-heading-icon"><GraduationCap size={20} /></div>
                <div>
                  <span className="qualification-eyebrow">STEP 2</span>
                  <h2>My qualifications</h2>
                  <p>Add a qualification that supports one of your selected teaching subjects. You are responsible for choosing the relevant credential.</p>
                </div>
              </div>

              {!applicationLocked ? (
                <div className="qualification-add-form">
                  <div className="form-group">
                    <label htmlFor="qualification-degree">Degree / Qualification *</label>
                    <input
                      id="qualification-degree"
                      value={form.title}
                      onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))}
                      placeholder="e.g. B.Sc. Mathematics"
                      maxLength={200}
                      disabled={!detailsReady || applicationLocked}
                    />
                  </div>
                  <div className="form-group">
                    <label htmlFor="qualification-institution">Institution / Board *</label>
                    <input
                      id="qualification-institution"
                      value={form.institution}
                      onChange={(event) => setForm((current) => ({ ...current, institution: event.target.value }))}
                      placeholder="College, university, or board"
                      maxLength={200}
                      disabled={!detailsReady || applicationLocked}
                    />
                  </div>
                  <div className="form-group">
                    <label htmlFor="qualification-year">Passing year *</label>
                    <input
                      id="qualification-year"
                      type="number"
                      min="1950"
                      max={new Date().getFullYear()}
                      value={form.year}
                      onChange={(event) => setForm((current) => ({ ...current, year: event.target.value }))}
                      placeholder="e.g. 2024"
                      disabled={!detailsReady || applicationLocked}
                    />
                  </div>
                  <div className="form-group">
                    <label htmlFor="qualification-subject">Subject this qualification supports *</label>
                    <select
                      id="qualification-subject"
                      value={form.subject}
                      onChange={(event) => setForm((current) => ({ ...current, subject: event.target.value }))}
                      disabled={!detailsReady || applicationLocked || !selectedSubjects.length}
                    >
                      <option value="">Choose a selected teaching subject</option>
                      {selectedSubjects.map((subject) => (
                        <option value={subject.name} key={subject._id}>{subject.name}</option>
                      ))}
                    </select>
                    {!selectedSubjects.length && <span className="tutor-field-help">Select at least one teaching subject in Step 1 first.</span>}
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary qualification-submit"
                    onClick={handleSubmit}
                    disabled={!detailsReady || applicationLocked || saving || Boolean(uploadingQualificationId) || !selectedSubjects.length}
                  >
                    <Plus size={18} />
                    {saving ? 'Saving qualification...' : 'Add qualification'}
                  </button>
                </div>
              ) : (
                <p>Your qualifications are locked while the application is being reviewed.</p>
              )}

              <div className="qualification-list-card qualification-list-card-inline">
                <div className="qualification-card-heading">
                  <div className="qualification-heading-icon"><FileText size={20} /></div>
                  <div>
                    <h3>My Qualifications</h3>
                    <p>{qualifications.length} {qualifications.length === 1 ? 'qualification' : 'qualifications'} added</p>
                  </div>
                </div>
                {qualifications.length ? (
                  <div className="qualification-list">
                    {qualifications.map((item) => (
                      <article className="qualification-item" key={item._id}>
                        <div className="qualification-item-top">
                          <div className="qualification-document-icon"><FileText size={23} /></div>
                          {!applicationLocked && (
                            <button
                              type="button"
                              className="qualification-delete"
                              onClick={() => handleDelete(item._id)}
                              disabled={saving || Boolean(uploadingQualificationId)}
                              aria-label={`Remove ${item.title}`}
                            >
                              <Trash2 size={18} />
                            </button>
                          )}
                        </div>
                        <h3>{item.title}</h3>
                        <p className="qualification-institution">{item.institution || 'Institution not provided'}</p>
                        {item.year && <p className="qualification-year">Passing year: {item.year}</p>}
                        <div className="form-group">
                          <label htmlFor={`qualification-subject-${item._id}`}>Subject this qualification supports *</label>
                          <select
                            id={`qualification-subject-${item._id}`}
                            value={selectedSubjects.some((subject) => subject.name === item.subject) ? item.subject : ''}
                            onChange={(event) => handleQualificationSubjectChange(item._id, event.target.value)}
                            disabled={!detailsReady || applicationLocked || saving || !selectedSubjects.length}
                          >
                            <option value="">Choose subject</option>
                            {selectedSubjects.map((subject) => (
                              <option value={subject.name} key={subject._id}>{subject.name}</option>
                            ))}
                          </select>
                        </div>
                        <div className="qualification-document-actions">
                          {item.hasDocument && <span className="qualification-document-name" title={item.documentName}>{item.documentName}</span>}
                          {!applicationLocked && (
                            <label className="qualification-upload-label">
                              {uploadingQualificationId === String(item._id)
                                ? 'Uploading...'
                                : item.hasDocument ? 'Replace qualification document' : 'Upload qualification document *'}
                              <input
                                type="file"
                                accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                                onChange={(event) => handleDocumentUpload(item._id, event)}
                                disabled={!detailsReady || applicationLocked || Boolean(uploadingQualificationId) || saving}
                                aria-label={`Upload subject-related qualification document for ${item.title}`}
                              />
                            </label>
                          )}
                          {item.hasDocument && !applicationLocked && (
                            <button
                              type="button"
                              className="qualification-document-remove"
                              onClick={() => handleDocumentRemove(item._id)}
                              disabled={Boolean(uploadingQualificationId) || saving}
                            >
                              Remove document
                            </button>
                          )}
                        </div>
                        {!item.hasDocument && <p className="qualification-submit-requirements">Required: upload a document that supports this qualification and the selected subject.</p>}
                      </article>
                    ))}
                  </div>
                ) : (
                  <div className="qualification-empty">
                    <GraduationCap size={38} />
                    <h3>No qualifications added yet</h3>
                    <p>Add your qualification above, then upload its supporting document here.</p>
                  </div>
                )}
              </div>
            </section>

            <section className="qualification-form-card qualification-step-card">
              <div className="qualification-card-heading">
                <div className="qualification-heading-icon"><FileText size={20} /></div>
                <div>
                  <span className="qualification-eyebrow">STEP 3</span>
                  <h2>Government identity proof</h2>
                  <p>Upload one valid government-issued identity document for identity verification. This is separate from your academic qualification.</p>
                </div>
              </div>
              <div className="qualification-document-actions">
                {identityDocument?.hasDocument && (
                  <span className="qualification-document-name" title={identityDocument.name}>{identityDocument.name}</span>
                )}
                {!applicationLocked && (
                  <label className="qualification-upload-label">
                    {uploadingQualificationId === 'identity'
                      ? 'Uploading ID...'
                      : identityDocument?.hasDocument ? 'Replace government ID' : 'Upload government ID *'}
                    <input
                      type="file"
                      accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                      onChange={handleIdentityDocumentUpload}
                      disabled={Boolean(uploadingQualificationId) || saving}
                      aria-label="Upload government-issued identity proof"
                    />
                  </label>
                )}
                {identityDocument?.hasDocument && !applicationLocked && (
                  <button
                    type="button"
                    className="qualification-document-remove"
                    onClick={handleIdentityDocumentRemove}
                    disabled={Boolean(uploadingQualificationId) || saving}
                  >
                    Remove identity document
                  </button>
                )}
              </div>
            </section>

            <section className="qualification-application-help-card">
              <strong>Before you submit</strong>
              <p>Required: at least one selected subject with teaching topics, one qualification linked to a selected subject with its supporting document, and one government-issued ID. Every qualification you add must have its own supporting document.</p>
            </section>

            {!applicationLocked && !embedded && (
              <section className="qualification-submit-panel" aria-label="Submit tutor application">
                <div>
                  <h2>Ready to submit?</h2>
                  <p>Review your profile details and all documents. Your application will be sent to the TutorRush team for verification.</p>
                </div>
                <button
                  type="button"
                  className="btn btn-primary qualification-submit"
                  onClick={handleApplicationSubmit}
                  disabled={
                    saving ||
                    !selectedSubjectIds.length ||
                    selectedSubjectIds.some((id) => !(subjectTopics[id] || '').split(',').some((topic) => topic.trim())) ||
                    !allDocumentsUploaded ||
                    qualifications.some((qualification) => !qualification.subject || !selectedSubjects.some((subject) => subject.name === qualification.subject))
                  }
                >
                  {saving ? 'Submitting...' : 'Submit tutor application'}
                </button>
              </section>
            )}
          </>
        )}
      </div>
    </Layout>
  );
}

export default Qualifications;
