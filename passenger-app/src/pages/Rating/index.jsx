import React, { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import api from '../../services/api';
import { useOrderStore } from '../../store/orderStore';
import { I, ServiceIcon } from '../../components/icons';
import { Stars } from '../../components/ui';
import { notificationOccurred } from '../../utils/haptics';

export default function Rating() {
  const { orderId } = useParams();
  const navigate = useNavigate();
  const { clear } = useOrderStore();
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [sending, setSending] = useState(false);

  const handleSubmit = async () => {
    setSending(true);
    try {
      await api.post('/ratings', { orderId: parseInt(orderId), rating, comment, targetRole: 'driver' });
    } catch (err) {
      // 409 — allaqachon baholangan: xato emas
      if (err?.response?.status !== 409) {
        notificationOccurred('error');
        alert('Xatolik yuz berdi');
        setSending(false);
        return;
      }
    }
    notificationOccurred('success');
    setSubmitted(true);
    clear();
    setTimeout(() => navigate('/'), 1500);
  };

  if (submitted) return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100vh' }}>
      <I n="done" size={64} color="var(--green)" />
      <div style={{ fontSize: 20, fontWeight: 600, marginTop: 12 }}>Rahmat!</div>
      <div style={{ color: '#888', marginTop: 4 }}>Bahoingiz qabul qilindi</div>
    </div>
  );

  return (
    <div style={{ padding: 24, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <div style={{ marginBottom: 12 }}><ServiceIcon code="taxi" size={64} /></div>
      <h2 style={{ marginBottom: 6 }}>Sayohat tugadi!</h2>
      <p style={{ color: '#888', marginBottom: 24 }}>Haydovchini baholang</p>

      <div style={{ marginBottom: 20 }}>
        <Stars value={rating} onChange={setRating} />
      </div>

      <textarea
        placeholder="Izoh qoldiring (ixtiyoriy)"
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        rows={3}
        style={{ width: '100%', padding: 12, borderRadius: 10, border: '1.5px solid #ddd', fontSize: 16, marginBottom: 16, resize: 'none' }}
      />

      <button className="btn block" disabled={!rating || sending} onClick={handleSubmit}>
        Baholash
      </button>

      <button onClick={() => { clear(); navigate('/'); }} style={{
        marginTop: 10, background: 'none', border: 'none', color: '#888', cursor: 'pointer', fontSize: 14,
      }}>
        O'tkazib yuborish
      </button>
    </div>
  );
}
