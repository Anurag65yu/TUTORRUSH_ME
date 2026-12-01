
import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  Star,
  MessageSquareText,
  Send,
  UserRound,
} from 'lucide-react';
import StudentLayout from '../../layouts/StudentLayout.jsx';
import { api, errorMessage } from '../../services/api.js';

function Reviews() {
  const location = useLocation();
  const [reviews, setReviews] = useState([]);
  const [appointments, setAppointments] = useState([]);
  const [rating, setRating] = useState(5);
  const [appointmentId, setAppointmentId] = useState(location.state?.appointmentId || '');
  const [comment, setComment] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    Promise.all([
      api.get('/reviews/mine'),
      api.get('/appointments', { params: { status: 'COMPLETED', limit: 100 } }),
    ])
      .then(([reviewsResponse, appointmentsResponse]) => {
        if (!active) return;
        setReviews(reviewsResponse.data.reviews.map((review) => ({
          id: review._id,
          appointmentId: review.appointmentId?._id,
          tutorName: review.tutorId?.userId?.name || 'Tutor',
          rating: review.rating,
          comment: review.comment,
          date: review.createdAt,
        })));
        setAppointments(appointmentsResponse.data.appointments);
      })
      .catch((requestError) => {
        if (active) setError(errorMessage(requestError, 'Unable to load your reviews.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  const averageRating = reviews.length
    ? (
        reviews.reduce((total, review) => total + review.rating, 0) /
        reviews.length
      ).toFixed(1)
    : '0.0';

  const resetForm = () => {
    setAppointmentId('');
    setRating(5);
    setComment('');
  };

  const reviewedAppointmentIds = new Set(reviews.map((review) => String(review.appointmentId)));
  const reviewableAppointments = appointments.filter((appointment) => !reviewedAppointmentIds.has(String(appointment._id)));

  const handleSubmit = async (event) => {
    event.preventDefault();
    try {
      await api.post('/reviews', { appointmentId, rating, comment: comment.trim() });
      const { data } = await api.get('/reviews/mine');
      setReviews(data.reviews.map((review) => ({
        id: review._id,
        appointmentId: review.appointmentId?._id,
        tutorName: review.tutorId?.userId?.name || 'Tutor',
        rating: review.rating,
        comment: review.comment,
        date: review.createdAt,
      })));
      setError('');
      setNotice('Your review has been submitted.');
      resetForm();
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to submit your review.'));
    }
  };

  const renderStars = (value, interactive = false, onSelect = () => {}) => (
    <div className={interactive ? 'review-star-input' : 'review-stars'}>
      {[1, 2, 3, 4, 5].map((star) =>
        interactive ? (
          <button
            type="button"
            key={star}
            className={`review-star-button ${
              star <= value ? 'selected' : ''
            }`}
            onClick={() => onSelect(star)}
            aria-label={`Rate ${star} out of 5 stars`}
            aria-pressed={star === value}
          >
            <Star
              size={27}
              fill={star <= value ? 'currentColor' : 'none'}
            />
          </button>
        ) : (
          <Star
            key={star}
            size={16}
            fill={star <= value ? 'currentColor' : 'none'}
          />
        )
      )}
    </div>
  );

  return (
    <StudentLayout>
      <div className="student-reviews-page">
        <div className="reviews-page-heading">
          <div>
            <h1>My Reviews</h1>
            <p>Share your learning experience and manage your feedback.</p>
          </div>
        </div>

        {notice && (
          <div className="reviews-notice" role="status">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice('')}>
              Dismiss
            </button>
          </div>
        )}
        {error && <div className="reviews-notice" role="alert">{error}</div>}

        <div className="reviews-overview-grid">
          <div className="card reviews-overview-card">
            <div className="reviews-overview-icon">
              <Star size={22} />
            </div>
            <div>
              <span>Average rating given</span>
              <strong>{averageRating} / 5</strong>
            </div>
          </div>

          <div className="card reviews-overview-card">
            <div className="reviews-overview-icon">
              <MessageSquareText size={22} />
            </div>
            <div>
              <span>Total reviews</span>
              <strong>{reviews.length}</strong>
            </div>
          </div>
        </div>

        <section className="card review-form-card">
          <div className="review-section-heading">
            <h2>Write a review</h2>
            <p>Tell other students about your learning experience.</p>
          </div>

          <form onSubmit={handleSubmit}>
            <div className="form-group">
              <label htmlFor="reviewAppointment">Completed appointment</label>
              <select id="reviewAppointment" value={appointmentId} onChange={(event) => setAppointmentId(event.target.value)} required>
                <option value="">Select a completed appointment</option>
                {reviewableAppointments.map((appointment) => (
                  <option key={appointment._id} value={appointment._id}>
                    {appointment.tutorId?.userId?.name || 'Tutor'} — {new Date(appointment.scheduledStart).toLocaleDateString('en-IN')}
                  </option>
                ))}
              </select>
              {!loading && reviewableAppointments.length === 0 && (
                <small>Only completed appointments without a review can be reviewed.</small>
              )}
            </div>

            <div className="review-rating-field">
              <label>Rate your experience</label>
              {renderStars(rating, true, setRating)}
              <span className="review-rating-label">
                {rating === 5
                  ? 'Excellent'
                  : rating === 4
                    ? 'Very good'
                    : rating === 3
                      ? 'Good'
                      : rating === 2
                        ? 'Fair'
                        : 'Needs improvement'}
              </span>
            </div>

            <div className="form-group">
              <label htmlFor="reviewComment">Your feedback</label>
              <textarea
                id="reviewComment"
                value={comment}
                onChange={(event) => setComment(event.target.value)}
                placeholder="What did you like about the session?"
                rows={4}
                maxLength={500}
                required
              />
              <span className="review-character-count">
                {comment.length}/500 characters
              </span>
            </div>

            <div className="review-form-actions">
              <button className="btn btn-primary" type="submit" disabled={loading || !reviewableAppointments.length}>
                <Send size={17} />
                Submit review
              </button>
            </div>
          </form>
        </section>

        <section className="reviews-list-section">
          <div className="review-section-heading">
            <h2>Your feedback</h2>
            <p>Reviews you have submitted for your tutors.</p>
          </div>

          {loading ? (
            <div className="card reviews-empty-state"><p>Loading reviews...</p></div>
          ) : reviews.length > 0 ? (
            <div className="student-reviews-list">
              {reviews.map((review) => (
                <article className="card student-review-card" key={review.id}>
                  <div className="student-review-header">
                    <div className="review-tutor-avatar">
                      <UserRound size={24} />
                    </div>

                    <div className="review-tutor-details">
                      <h3>{review.tutorName}</h3>
                    </div>

                    <span className="review-date">
                      {new Date(review.date).toLocaleDateString('en-IN', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric'
                      })}
                    </span>
                  </div>

                  <div className="student-review-rating">
                    {renderStars(review.rating)}
                    <strong>{review.rating}.0</strong>
                  </div>

                  <p className="student-review-comment">{review.comment}</p>

                </article>
              ))}
            </div>
          ) : (
            <div className="card reviews-empty-state">
              <MessageSquareText size={40} />
              <h3>No reviews yet</h3>
              <p>Your submitted reviews will appear here.</p>
            </div>
          )}
        </section>

      </div>
    </StudentLayout>
  );
}

export default Reviews;
