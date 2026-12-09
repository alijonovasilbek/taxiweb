import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../services/api';
import { I } from '../components/icons';
import { Btn, Card, Field, Header, Input, Switch, errText, toast } from '../components/ui';

const EMPTY = {
  name: '', category_id: '', description: '', phone: '', address: '', lat: '', lng: '', work_from: '08:00', work_to: '21:00',
  pickup: true, platform_delivery: true, own_delivery: false, own_delivery_fee: '0', min_order: '0',
  work_days: [1, 2, 3, 4, 5, 6, 7], break_from: '', break_to: '', license_no: '',
  amenities: '', check_in_time: '14:00', check_out_time: '12:00',
};
const DAYS = [[1, 'Du'], [2, 'Se'], [3, 'Ch'], [4, 'Pa'], [5, 'Ju'], [6, 'Sh'], [7, 'Ya']];

/** Xarita havolasidan (Yandex/Google) yoki "41.06, 71.82" ko'rinishidagi matndan koordinata */
function parseCoords(text) {
  const s = decodeURIComponent(text || '');
  let m = s.match(/[?&](?:ll|pt)=(-?\d+\.\d+),(-?\d+\.\d+)/); // Yandex: lng,lat
  if (m) return { lat: m[2], lng: m[1] };
  m = s.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) || s.match(/[?&]q=(-?\d+\.\d+),(-?\d+\.\d+)/) || s.match(/^\s*(-?\d+\.\d+)\s*[,; ]\s*(-?\d+\.\d+)\s*$/);
  if (m) return { lat: m[1], lng: m[2] };
  return null;
}

function ShopForm({ initial, submitLabel, onSubmit }) {
  const [f, setF] = useState(initial);
  const [cats, setCats] = useState([]);
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState('');
  useEffect(() => { api.get('/market/categories', { params: { section: 'all' } }).then(({ data }) => setCats(data)).catch(() => {}); }, []);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const flag = (k) => () => setF({ ...f, [k]: !f[k] });

  const locate = () => {
    if (!navigator.geolocation) return toast('Brauzer joylashuvni bermaydi', 'err');
    navigator.geolocation.getCurrentPosition(
      (p) => { setF((x) => ({ ...x, lat: p.coords.latitude.toFixed(6), lng: p.coords.longitude.toFixed(6) })); toast('Joylashuv olindi'); },
      () => toast("Joylashuvga ruxsat berilmadi", 'err'), { enableHighAccuracy: true, timeout: 15000 });
  };
  const fromLink = (v) => {
    setLink(v);
    const c = parseCoords(v);
    if (c) { setF((x) => ({ ...x, lat: c.lat, lng: c.lng })); toast('Koordinatalar olindi'); }
  };
  const submit = async (e) => {
    e.preventDefault();
    if (!f.lat || !f.lng) return toast("Do'kon joylashuvini belgilang", 'err');
    setBusy(true);
    try {
      await onSubmit({
        ...f, category_id: f.category_id ? Number(f.category_id) : null, lat: Number(f.lat), lng: Number(f.lng),
        phone: f.phone || null, description: f.description || null,
        own_delivery_fee: Number(f.own_delivery_fee) || 0, min_order: Number(f.min_order) || 0,
        work_from: String(f.work_from).slice(0, 5), work_to: String(f.work_to).slice(0, 5),
        work_days: f.work_days, break_from: f.break_from ? String(f.break_from).slice(0, 5) : null,
        break_to: f.break_to ? String(f.break_to).slice(0, 5) : null, license_no: (f.license_no || '').trim() || null,
        amenities: String(f.amenities || '').split(',').map((x) => x.trim()).filter(Boolean),
        check_in_time: String(f.check_in_time || '14:00').slice(0, 5), check_out_time: String(f.check_out_time || '12:00').slice(0, 5),
      });
    } catch (err) { toast(errText(err), 'err'); } finally { setBusy(false); }
  };
  const hasPoint = f.lat && f.lng;
  const section = cats.find((c) => String(c.id) === String(f.category_id))?.section;
  const pharmacy = section === 'pharmacy';
  const resort = section === 'resort';
  const day = (d) => () => setF({ ...f, work_days: f.work_days.includes(d) ? f.work_days.filter((x) => x !== d) : [...f.work_days, d].sort() });
  const always = () => setF({ ...f, work_from: '00:00', work_to: '23:59', work_days: [1, 2, 3, 4, 5, 6, 7], break_from: '', break_to: '' });
  return (
    <form onSubmit={submit}>
      <Card style={{ padding: 22, marginBottom: 14 }}>
        <Field label={resort ? 'Nomi *' : "Do'kon nomi *"}><Input value={f.name} onChange={set('name')} maxLength={120} required /></Field>
        <Field label="Kategoriya" hint="Dorixona bo'lsangiz — «Dorixonalar» guruhidan tanlang: mijozlar sizni alohida Dorixonalar bo'limida ko'radi">
          <select className="field" value={f.category_id || ''} onChange={set('category_id')}>
            <option value="">Tanlang</option>
            {[['market', "Market (do'konlar)"], ['pharmacy', 'Dorixonalar'], ['resort', 'Sanatoriyalar va dam olish']].map(([k, label]) => (
              <optgroup key={k} label={label}>
                {cats.filter((c) => (c.section || 'market') === k).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </optgroup>
            ))}
          </select>
        </Field>
        {pharmacy && (
          <Field label="Litsenziya raqami *" hint="Dorixona faoliyati uchun litsenziya. O'zgartirsangiz — administrator qayta tekshiradi">
            <Input value={f.license_no || ''} onChange={set('license_no')} maxLength={60} required placeholder="Masalan: LS-0012345" />
          </Field>
        )}
        <Field label="Tavsif" hint={resort ? "Davolash yo'nalishlari, sharoitlar, ovqatlanish" : 'Nima sotasiz, qanday afzalliklaringiz bor'}><textarea className="field" rows={3} value={f.description || ''} onChange={set('description')} maxLength={1000} /></Field>
        <Field label={resort ? 'Qabulxona telefoni' : "Do'kon telefoni"}><Input value={f.phone || ''} onChange={set('phone')} placeholder="+998 90 123 45 67" maxLength={20} /></Field>
      </Card>
      <Card style={{ padding: 22, marginBottom: 14 }}>
        <h3 style={{ marginTop: 0 }}>Manzil</h3>
        <Field label="Manzil (matn) *"><Input value={f.address} onChange={set('address')} placeholder="Chortoq, Navoiy ko'chasi 12, bozor yonida" required /></Field>
        <div className="row" style={{ flexWrap: 'wrap', marginBottom: 10 }}>
          <Btn type="button" kind="ghost" onClick={locate}><I n="nav" /> Hozirgi joylashuvim (do'konda turgan bo'lsangiz)</Btn>
          {hasPoint && <a className="btn plain" href={`https://yandex.uz/maps/?pt=${f.lng},${f.lat}&z=17&l=map`} target="_blank" rel="noreferrer"><I n="map" /> Xaritada tekshirish</a>}
        </div>
        <Field label="Yoki xarita havolasini qo'ying" hint="Yandex yoki Google xaritada do'koningizni topib, havolani nusxalang">
          <Input value={link} onChange={(e) => fromLink(e.target.value)} placeholder="https://yandex.uz/maps/?ll=…" />
        </Field>
        <div className="row">
          <div style={{ flex: 1 }}><Field label="Kenglik (lat)"><Input value={f.lat} onChange={set('lat')} inputMode="decimal" /></Field></div>
          <div style={{ flex: 1 }}><Field label="Uzunlik (lng)"><Input value={f.lng} onChange={set('lng')} inputMode="decimal" /></Field></div>
        </div>
      </Card>
      {resort && (
        <Card style={{ padding: 22, marginBottom: 14 }}>
          <h3 style={{ marginTop: 0 }}>Joylashish tartibi</h3>
          <div className="row">
            <div style={{ flex: 1 }}><Field label="Kirish vaqti (check-in)"><Input type="time" value={String(f.check_in_time).slice(0, 5)} onChange={set('check_in_time')} /></Field></div>
            <div style={{ flex: 1 }}><Field label="Chiqish vaqti (check-out)"><Input type="time" value={String(f.check_out_time).slice(0, 5)} onChange={set('check_out_time')} /></Field></div>
          </div>
          <Field label="Hudud qulayliklari" hint="Vergul bilan: Basseyn, Davolash muolajalari, Restoran, Wi-Fi, Avtoturargoh">
            <Input value={f.amenities} onChange={set('amenities')} />
          </Field>
        </Card>
      )}
      {!resort && <Card style={{ padding: 22, marginBottom: 14 }}>
        <h3 style={{ marginTop: 0 }}>Ish tartibi va topshirish</h3>
        <div className="row">
          <div style={{ flex: 1 }}><Field label="Ochiladi"><Input type="time" value={String(f.work_from).slice(0, 5)} onChange={set('work_from')} /></Field></div>
          <div style={{ flex: 1 }}><Field label="Yopiladi"><Input type="time" value={String(f.work_to).slice(0, 5)} onChange={set('work_to')} /></Field></div>
        </div>
        <Field label="Ish kunlari">
          <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
            {DAYS.map(([d, l]) => (
              <button key={d} type="button" className={`btn ${f.work_days.includes(d) ? '' : 'ghost'}`} style={{ minWidth: 48 }} onClick={day(d)}>{l}</button>
            ))}
            <button type="button" className="btn plain" onClick={always}>24/7 (kecha-kunduz)</button>
          </div>
        </Field>
        <div className="row">
          <div style={{ flex: 1 }}><Field label="Tanaffus boshlanishi" hint="Ixtiyoriy — tushlik vaqtida bron qabul qilinmaydi"><Input type="time" value={String(f.break_from || '').slice(0, 5)} onChange={set('break_from')} /></Field></div>
          <div style={{ flex: 1 }}><Field label="Tanaffus tugashi"><Input type="time" value={String(f.break_to || '').slice(0, 5)} onChange={set('break_to')} /></Field></div>
        </div>
        <label className="row" style={{ marginBottom: 10 }}><Switch on={f.pickup} onChange={flag('pickup')} /> Mijoz o'zi olib ketadi</label>
        <label className="row" style={{ marginBottom: 10 }}><Switch on={f.platform_delivery} onChange={flag('platform_delivery')} /> Platforma kuryeri yetkazadi (narxni tizim hisoblaydi, mijoz kuryerga to'laydi)</label>
        <label className="row" style={{ marginBottom: 10 }}><Switch on={f.own_delivery} onChange={flag('own_delivery')} /> O'z kuryerimiz yetkazadi</label>
        {f.own_delivery && <Field label="O'z kuryeringiz yetkazish narxi, so'm"><Input value={f.own_delivery_fee} inputMode="numeric" onChange={(e) => setF({ ...f, own_delivery_fee: e.target.value.replace(/\D/g, '') })} /></Field>}
        <Field label="Minimal buyurtma, so'm" hint="0 — cheklov yo'q"><Input value={f.min_order} inputMode="numeric" onChange={(e) => setF({ ...f, min_order: e.target.value.replace(/\D/g, '') })} /></Field>
      </Card>}
      <Btn disabled={busy}><I n="check" /> {submitLabel}</Btn>
    </form>
  );
}

export function Apply({ first, onDone }) {
  const nav = useNavigate();
  return (
    <div>
      <Header title={first ? "Do'koningizni Chortoq Market'ga qo'shing" : "Yangi do'kon"}
        sub="Ariza administrator tomonidan tekshiriladi. Tasdiqlangach do'kon mijozlarga ko'rinadi." />
      <ShopForm initial={EMPTY} submitLabel="Arizani yuborish" onSubmit={async (body) => {
        const { data } = await api.post('/market/shops', body);
        toast('Ariza yuborildi');
        onDone(data);
        nav("/products");
      }} />
    </div>
  );
}

export function ShopSettings({ shop, onSaved }) {
  const [logoBusy, setLogoBusy] = useState(false);
  if (shop.my_role !== 'owner') return <div className="muted">Sozlamalarni faqat do'kon egasi o'zgartiradi.</div>;
  const initial = Object.fromEntries(Object.keys(EMPTY).map((k) => [k, shop[k] ?? EMPTY[k]]));
  initial.lat = String(shop.lat); initial.lng = String(shop.lng);
  initial.own_delivery_fee = String(Math.round(shop.own_delivery_fee || 0));
  initial.min_order = String(Math.round(shop.min_order || 0));
  initial.break_from = shop.break_from ? String(shop.break_from).slice(0, 5) : '';
  initial.break_to = shop.break_to ? String(shop.break_to).slice(0, 5) : '';
  initial.license_no = shop.license_no || '';
  initial.amenities = (shop.amenities || []).join(', ');
  initial.check_in_time = String(shop.check_in_time || '14:00').slice(0, 5);
  initial.check_out_time = String(shop.check_out_time || '12:00').slice(0, 5);
  const upload = (kind) => async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLogoBusy(true);
    try {
      const fd = new FormData(); fd.append('file', file);
      await api.post(`/market/shops/${shop.id}/${kind}`, fd);
      toast({ logo: 'Logo yangilandi', cover: 'Muqova yangilandi', license: 'Litsenziya yuklandi' }[kind]); onSaved();
    } catch (err) { toast(errText(err), 'err'); } finally { setLogoBusy(false); e.target.value = ''; }
  };
  return (
    <div>
      <Header title={shop.section === 'resort' ? 'Sanatoriya sozlamalari' : "Do'kon sozlamalari"} sub={shop.name} />
      <Card style={{ padding: 22, marginBottom: 14 }}>
        <div className="row">
          {shop.logo_url ? <img src={shop.logo_url} alt="" style={{ width: 72, height: 72, borderRadius: 16, objectFit: 'cover' }} />
            : <span className="prod-thumb" style={{ width: 72, height: 72 }}><I n="shop" size={28} /></span>}
          <div>
            <b>Logo</b>
            <div className="faint" style={{ fontSize: 12, marginBottom: 6 }}>Kvadrat rasm — do'kon nomi yonida chiqadi</div>
            <input type="file" accept="image/*" disabled={logoBusy} onChange={upload('logo')} />
          </div>
        </div>
        <div style={{ marginTop: 18 }}>
          <b>Muqova rasmi</b>
          <div className="faint" style={{ fontSize: 12, marginBottom: 6 }}>Keng rasm (do'kon fasadi yoki vitrina) — ilovada do'kon kartasi va sahifasi tepasida chiqadi</div>
          {shop.cover_url ? <img src={shop.cover_url} alt="" style={{ width: '100%', maxWidth: 520, aspectRatio: '16/7', borderRadius: 16, objectFit: 'cover', display: 'block', marginBottom: 8 }} /> : null}
          <input type="file" accept="image/*" disabled={logoBusy} onChange={upload('cover')} />
        </div>
        {shop.section === 'pharmacy' && (
          <div style={{ marginTop: 18 }}>
            <b>Litsenziya hujjati</b> {shop.license_file ? <span className="badge green">Yuklangan</span> : <span className="badge orange">Yuklanmagan</span>}
            <div className="faint" style={{ fontSize: 12, margin: '4px 0 6px' }}>Rasm yoki PDF. Faqat administrator ko'radi, mijozlarga ko'rinmaydi.</div>
            <input type="file" accept="image/*,application/pdf" disabled={logoBusy} onChange={upload('license')} />
          </div>
        )}
      </Card>
      <ShopForm key={shop.id} initial={initial} submitLabel="Saqlash" onSubmit={async (body) => {
        const { data } = await api.put(`/market/shops/${shop.id}`, body);
        toast(data.status === 'pending' && shop.status === 'approved'
          ? "Saqlandi. Dorixona ma'lumotlari administrator tekshiruviga yuborildi" : 'Saqlandi');
        onSaved();
      }} />
    </div>
  );
}
