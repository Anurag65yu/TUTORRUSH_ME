import { Fragment, useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  BookOpen,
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
    if (!allDocumentsUploaded) {
      setError('Upload your identity proof and a supporting document for every qualification before submitting.');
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
  }, [selectedSubjectIds, subjectTopics, allDocumentsUploaded, embedded, navigate]);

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
      <div className="qualification-page">
        <div className="qualification-header">
          <div>
            <span className="qualification-eyebrow">TUTOR CREDENTIALS</span>
            <h1>{embedded ? 'Teaching Application' : 'Qualifications'}</h1>
            <p>Complete your teaching topics, qualifications, and supporting documents for one admin review.</p>
          </div>
          <div className="qualification-header-icon"><GraduationCap size={36} /></div>
        </div>

        {loading && <div role="status">Loading qualifications...</div>}
        {error && <div className="qualification-message" role="alert">{error}</div>}
        {message && <div className="qualification-message" role="status">{message}</div>}

        {!loading && !detailsReady ? (
          <section className="qualification-info">
            <p>Before applying, save your personal details, city, professional introduction, experience, and teaching mode. You can choose when to accept requests after approval.</p>
            {!embedded && <div className="tutor-application-actions">
              <Link to="/tutor/profile" className="btn btn-primary">Complete tutor profile</Link>
            </div>}
          </section>
        ) : (
          <>
            <section className={`qualification-application-status status-${applicationStatus.toLowerCase()}`} aria-live="polite">
              <strong>Application status: {applicationStatus.replaceAll('_', ' ')}</strong>
              {applicationStatus === 'DRAFT' && <span>Your basic details are saved. Complete your qualifications, subjects, topics, and documents below, then submit the application for review.</span>}
              {applicationStatus === 'SUBMITTED' && <span>Your application is with the admin team. Your teaching subjects and documents are locked while it is under review.</span>}
              {applicationStatus === 'INTERVIEW_SCHEDULED' && interview?.scheduledAt && (
                <span>
                  Online interview: {new Date(interview.scheduledAt).toLocaleString()} ·{' '}
                  <a href={interview.meetingUrl} target="_blank" rel="noreferrer">Join interview</a>
                </span>
              )}
              {applicationStatus === 'INTERVIEW_COMPLETED' && <span>Your interview is complete. The admin team will send you a final application decision.</span>}
              {applicationStatus === 'APPROVED' && <span>Your tutor application is approved and your tutor profile is active.</span>}
              {applicationStatus === 'REJECTED' && <span>This application received a final rejection and cannot be resubmitted.</span>}
            </section>

            {!applicationLocked && (
              <section className="qualification-form-card">
                <div className="qualification-card-heading">
                  <div className="qualification-heading-icon"><FileText size={20} /></div>
                  <div>
                    <h2>Identity proof</h2>
                    <p>Upload one government-issued identity document for verification.</p>
                  </div>
                </div>
                <div className="qualification-document-actions">
                  {identityDocument?.hasDocument && (
                    <span className="qualification-document-name" title={identityDocument.name}>
                      {identityDocument.name}
                    </span>
                  )}
                  <label className="qualification-upload-label">
                    {uploadingQualificationId === 'identity'
                      ? 'Uploading...'
                      : identityDocument?.hasDocument ? 'Replace identity document' : 'Upload identity document'}
                    <input
                      type="file"
                      accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                      onChange={handleIdentityDocumentUpload}
                      disabled={Boolean(uploadingQualificationId) || saving}
                      aria-label="Upload identity document"
                    />
                  </label>
                  {identityDocument?.hasDocument && (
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
            )}

          <div className="qualification-grid">
            <section className="qualification-form-card">
              <div className="qualification-card-heading">
                <div className="qualification-heading-icon"><Plus size={20} /></div>
                <div><h2>Add subject-related credential</h2><p>Upload a certificate or other document that supports the subject or topic you want to teach.</p></div>
              </div>
              {!applicationLocked ? <div className="qualification-add-form">
                <div className="form-group">
                  <label htmlFor="qualification-degree">Degree / Qualification *</label>
                  <input
                    id="qualification-degree"
                    value={form.title}
                    onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))}
                    maxLength={200}
                    required
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="qualification-institution">Institution / Board *</label>
                  <input
                    id="qualification-institution"
                    value={form.institution}
                    onChange={(event) => setForm((current) => ({ ...current, institution: event.target.value }))}
                    maxLength={200}
                    required
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="qualification-year">Passing Year *</label>
                  <input
                    id="qualification-year"
                    type="number"
                    min="1950"
                    max={new Date().getFullYear()}
                    value={form.year}
                    onChange={(event) => setForm((current) => ({ ...current, year: event.target.value }))}
                    required
                  />
                </div>
                <button type="button" className="btn btn-primary qualification-submit" onClick={handleSubmit} disabled={saving || Boolean(uploadingQualificationId)}>
                  <Plus size={18} />
                  {saving ? 'Saving...' : 'Add Qualification'}
                </button>
              </div> : <p>Your submitted qualifications are locked for admin review.</p>}
            </section>

            <section className="qualification-list-card">
              <div className="qualification-card-heading">
                <div className="qualification-heading-icon"><FileText size={20} /></div>
                <div>
                  <h2>My Qualifications</h2>
                  <p>{qualifications.length} {qualifications.length === 1 ? 'qualification' : 'qualifications'}</p>
                </div>
              </div>
              {qualifications.length ? (
                <div className="qualification-list">
                  {qualifications.map((item) => (
                    <article className="qualification-item" key={item._id}>
                      <div className="qualification-item-top">
                        <div className="qualification-document-icon"><FileText size={23} /></div>
                        {!applicationLocked && <button
                          type="button"
                          className="qualification-delete"
                          onClick={() => handleDelete(item._id)}
                          disabled={saving || Boolean(uploadingQualificationId)}
                          aria-label={`Remove ${item.title}`}
                        >
                          <Trash2 size={18} />
                        </button>}
                      </div>
                      <h3>{item.title}</h3>
                      <p className="qualification-institution">{item.institution || 'Institution not provided'}</p>
                      {item.year && <p className="qualification-year">Passing year: {item.year}</p>}
                      <div className="qualification-document-actions">
                        {item.hasDocument && (
                          <span className="qualification-document-name" title={item.documentName}>
                            {item.documentName}
                          </span>
                        )}
                        {!applicationLocked && <label className="qualification-upload-label">
                          {uploadingQualificationId === String(item._id)
                            ? 'Uploading...'
                            : item.hasDocument ? 'Replace document' : 'Upload document'}
                          <input
                            type="file"
                            accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                            onChange={(event) => handleDocumentUpload(item._id, event)}
                            disabled={Boolean(uploadingQualificationId) || saving}
                            aria-label={`Upload document for ${item.title}`}
                          />
                        </label>}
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
                    </article>
                  ))}
                </div>
              ) : (
                <div className="qualification-empty">
                  <GraduationCap size={42} />
                  <h3>No qualifications added</h3>
                  <p>Add credentials and upload their supporting documents.</p>
                </div>
              )}
              <div className="qualification-footer-note">
                <AlertCircle size={17} />
                <span>Qualifications are stored in your profile for administrator review.</span>
              </div>
            </section>
          </div>

            {!applicationLocked && (
              <section className="qualification-form-card qualification-application-card">
                <div className="qualification-card-heading">
                  <div className="qualification-heading-icon"><BookOpen size={20} /></div>
                  <div><h2>Teaching application</h2><p>Select the subjects you want to teach.</p></div>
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
                            placeholder="Topics you can teach (comma-separated)"
                            aria-label={`Topics you teach in ${subject.name}`}
                            required
                          />
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p role="status">There are no active catalogue subjects to apply for.</p>
                )}
                <p className="qualification-application-help">
                  Add at least one topic for each selected subject, upload one identity proof, and attach a supporting PDF/JPG/PNG document to every qualification. Admins manually review documents before making a decision.
                </p>
                <p className="qualification-application-help">
                  Your current location pin will be saved as your teaching service area to calculate approximate distance for students. Your exact coordinates are never shown on your public profile. If location access is unavailable, you can still apply using the city entered in your profile.
                </p>
              </section>
            )}
          {!applicationLocked && !embedded && (
            <section className="qualification-submit-panel" aria-label="Submit tutor application">
              <div>
                <h2>Ready to submit?</h2>
                <p>
                  Review your personal details, identity proof, selected subjects and topics,
                  and uploaded credentials. You can’t edit these details while your
                  application is being reviewed.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-primary qualification-submit"
                onClick={handleApplicationSubmit}
                disabled={
                  saving ||
                  !selectedSubjectIds.length ||
                  selectedSubjectIds.some((id) => !(subjectTopics[id] || '').split(',').some((topic) => topic.trim())) ||
                  !allDocumentsUploaded
                }
              >
                {saving ? 'Submitting...' : 'Submit tutor application'}
              </button>
              {(!selectedSubjectIds.length ||
                selectedSubjectIds.some((id) => !(subjectTopics[id] || '').split(',').some((topic) => topic.trim())) ||
                !allDocumentsUploaded) && (
                <p className="qualification-submit-requirements">
                  To submit, choose at least one subject with a topic, upload your ID,
                  and add at least one qualification with its supporting document.
                </p>
              )}
            </section>
          )}
          </>
        )}
      </div>
    </Layout>
  );
}

export default Qualifications;
