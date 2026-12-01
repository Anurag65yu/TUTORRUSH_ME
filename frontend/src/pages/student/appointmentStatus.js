const completedAppointmentStatuses = ['SESSION_COMPLETED', 'COMPLETED'];

function appointmentDisplayStatus(appointment) {
  if (['CANCELLED', 'REJECTED'].includes(appointment.status)) return 'Cancelled';
  if (completedAppointmentStatuses.includes(appointment.status)) {
    return appointment.paymentStatus === 'PAID' ? 'Completed' : 'Payment due';
  }
  return 'Upcoming';
}

export { appointmentDisplayStatus };
