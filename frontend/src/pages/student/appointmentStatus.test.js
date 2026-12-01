import assert from 'node:assert/strict';
import test from 'node:test';
import { appointmentDisplayStatus } from './appointmentStatus.js';

test('completed sessions with paid appointments are not shown as upcoming', () => {
  assert.equal(
    appointmentDisplayStatus({ status: 'SESSION_COMPLETED', paymentStatus: 'PAID' }),
    'Completed'
  );
  assert.equal(
    appointmentDisplayStatus({ status: 'COMPLETED', paymentStatus: 'PAID' }),
    'Completed'
  );
});

test('completed sessions with unpaid appointments remain marked payment due', () => {
  assert.equal(
    appointmentDisplayStatus({ status: 'SESSION_COMPLETED', paymentStatus: 'PENDING' }),
    'Payment due'
  );
});

test('active and cancelled appointments retain their existing display categories', () => {
  assert.equal(
    appointmentDisplayStatus({ status: 'CONFIRMED', paymentStatus: 'PENDING' }),
    'Upcoming'
  );
  assert.equal(
    appointmentDisplayStatus({ status: 'CANCELLED', paymentStatus: 'PAID' }),
    'Cancelled'
  );
});
