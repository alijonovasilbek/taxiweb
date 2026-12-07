/**
 * Do'kon / dorixona sahifasi: muqova, sevimlilarga qo'shish, ish jadvali, bo'limlar, mahsulotlar (2 ustun),
 * mahsulot tafsiloti (rasmlar galereyasi), savat (soni +/−, qoldiqdan oshmaydi) va mijozlar sharhlari.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, Image, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  cartCount, cartTotal, imageSrc, maxQty, mk, num, scheduleText, SECTIONS, setFavorite, step, useCart, useMerchant,
  useReviews, worksToday, type Product,
} from '../../../api/market';
import { myLocation } from '../../../components/PlacePicker';
import { Cover, Thumb } from '../../../components/Thumb';
import { Badge, Empty, Icon, money, T } from '../../../components/ui';
import { fmtDateTime } from '../../../lib/format';
import { font, useTheme } from '../../../theme';

export default function ShopPage() {
  const t = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string; focus?: string }>();
  // Joylashuv xarita/ro'yxatdan keshda bo'ladi — masofa ko'rinishi uchun uzatiladi
  const here = useQuery({ queryKey: ['market-here'], queryFn: () => myLocation().catch(() => null), staleTime: 5 * 60_000 });
  const shop = useMerchant(Number(id), here.data);
  const reviews = useReviews(Number(id));
  const cart = useCart();
  const [section, setSection] = useState<string | null>(null);
  const [detail, setDetail] = useState<Product | null>(null);
  const [fav, setFav] = useState<boolean | null>(null);
  const { width } = useWindowDimensions();
  const cardW = (Math.min(width, 520) - 16 * 2 - 10) / 2;
  const m = shop.data;

  const products = useMemo(() => (m?.products ?? []).filter((p) => !section || p.section === section), [m, section]);
  const groups = useMemo(() => {
    const map = new Map<string, Product[]>();
    products.forEach((p) => { const k = p.section || 'Boshqa'; map.set(k, [...(map.get(k) ?? []), p]); });
    return [...map.entries()];
  }, [products]);

  const change = (p: Product, qty: number) => {
    if (!m) return;
    const q = Math.round(Math.min(qty, maxQty(p)) * 100) / 100;
    if (qty > maxQty(p)) Alert.alert('Qoldiq yetarli emas', `«${p.name}» — faqat ${maxQty(p)} ${p.unit} qolgan`);
    const apply = () => cart.set({ id: m.id, name: m.name, section: m.section ?? 'market' }, p, q);
    if (cart.merchant && cart.merchant.id !== m.id && qty > 0) {
      Alert.alert('Savatda boshqa do‘kon mahsulotlari bor', `«${cart.merchant.name}» savati tozalanib, yangi savat boshlansinmi? Bir bron — bitta do'kondan.`, [
        { text: 'Yo‘q', style: 'cancel' }, { text: 'Ha, tozalash', style: 'destructive', onPress: apply },
      ]);
      return;
    }
    apply();
  };
  const inCart = cart.merchant?.id === m?.id;
  const isFav = fav ?? !!m?.is_fav;
  const toggleFav = async () => {
    if (!m) return;
    setFav(!isFav);
    try {
      await setFavorite(m.id, !isFav);
      void qc.invalidateQueries({ queryKey: ['market-merchants'] });
      void qc.invalidateQueries({ queryKey: mk.merchant(m.id) });
    } catch {
      setFav(isFav);
    }
  };

  if (shop.isLoading || here.isLoading) return <View style={{ flex: 1, backgroundColor: t.bg }} />;
  if (!m) {
    return (
      <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: insets.top + 40 }}>
        <Empty icon="shop" title="Do'kon topilmadi" text="U yopilgan yoki vaqtincha ishlamayapti" />
      </View>
    );
  }
  const modes = [m.pickup && "O'zi olib ketish", (m.platform_delivery || m.own_delivery) && 'Yetkazib berish'].filter(Boolean).join(' · ');
  const S = SECTIONS[m.section ?? 'market'];
  const icon = m.category_icon || S.icon;
  const openText = m.open_now ? (m.always_open ? 'Ochiq · 24/7' : `Ochiq · ${String(m.work_to).slice(0, 5)} gacha`)
    : !worksToday(m) ? 'Bugun dam olish kuni' : `Yopiq · ${String(m.work_from).slice(0, 5)} da ochiladi`;
  const stars = (reviews.data ?? []).slice(0, 5);
  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 130 }} stickyHeaderIndices={m.sections.length > 1 ? [2] : undefined}>
        <View>
          <Cover url={m.cover_url || m.logo_url} icon={icon} height={210 + insets.top} />
          <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.18)' }]} pointerEvents="none" />
          <Pressable onPress={() => router.back()} hitSlop={10} style={[s.round, { left: 16, top: insets.top + 10, backgroundColor: t.card, borderColor: t.line }]}>
            <Icon n="back" size={22} />
          </Pressable>
          <Pressable onPress={toggleFav} hitSlop={10} style={[s.round, { right: 16, top: insets.top + 10, backgroundColor: t.card, borderColor: t.line }]}>
            <Icon n="heart" size={22} color={isFav ? t.primary : t.text} filled={isFav} />
          </Pressable>
        </View>
        <View style={{ paddingHorizontal: 16, gap: 10 }}>
          <View style={{ flexDirection: 'row', gap: 14, alignItems: 'flex-end', marginTop: -34 }}>
            <View style={[s.logo, { borderColor: t.bg, backgroundColor: t.card }]}><Thumb url={m.logo_url} icon={icon} size={76} /></View>
            <View style={{ flex: 1, gap: 4, paddingBottom: 2 }}>
              <Text style={[s.name, { color: t.text }]} numberOfLines={2}>{m.name}</Text>
              <T kind="small">{m.category || S.shop}{m.distance_km != null ? ` · ${m.distance_km} km` : ''}</T>
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
            <Badge text={openText} tone={m.open_now ? 'green' : 'neutral'} />
            {m.rating_count ? <Badge text={`★ ${Number(m.rating).toFixed(1)} (${m.rating_count})`} tone="orange" /> : null}
            {m.orders_done ? <Badge text={`${m.orders_done} ta bron`} tone="neutral" /> : null}
          </View>
          {m.description ? <T kind="muted">{m.description}</T> : null}
          <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
            <Icon n="clock" size={16} color={t.primary} /><T kind="small" style={{ flex: 1 }}>{scheduleText(m)}</T>
          </View>
          <Pressable onPress={() => Linking.openURL(`https://yandex.uz/maps/?pt=${m.lng},${m.lat}&z=17&l=map`)} style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
            <Icon n="pin" size={16} color={t.primary} /><T kind="small" style={{ flex: 1 }} numberOfLines={2}>{m.address}</T>
            {m.phone ? (
              <Pressable onPress={() => Linking.openURL(`tel:${m.phone}`)} hitSlop={8} style={[s.call, { backgroundColor: t.primarySoft }]}>
                <Icon n="call" size={18} color={t.primary} />
              </Pressable>
            ) : null}
          </Pressable>
          <T kind="small">{modes}{num(m.min_order) > 0 ? ` · minimal buyurtma ${money(m.min_order)}` : ''}</T>
          {m.section === 'pharmacy' && m.license_no ? <T kind="small">Litsenziya: {m.license_no}</T> : null}
        </View>
        {m.sections.length > 1 ? (
          <View style={{ backgroundColor: t.bg, paddingVertical: 8 }}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}>
              {[null, ...m.sections].map((sec) => {
                const on = section === sec;
                return (
                  <Pressable key={sec ?? 'all'} onPress={() => setSection(sec)} style={[s.chip, { backgroundColor: on ? t.ink : t.card, borderColor: on ? t.ink : t.line }]}>
                    <Text style={[s.chipText, { color: on ? t.onInk : t.text }]}>{sec ?? 'Hammasi'}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        ) : <View />}
        <View style={{ paddingHorizontal: 16, gap: 12 }}>
          {!m.products.length ? <Empty icon="package" title="Hali mahsulot qo'shilmagan" /> : null}
          {groups.map(([sec, list]) => (
            <View key={sec} style={{ gap: 10 }}>
              {m.sections.length ? <T kind="label">{sec}</T> : null}
              <View style={s.grid}>
                {list.map((p) => (
                  <ProductCard key={p.id} p={p} width={cardW} icon={S.item} open={m.open_now}
                    qty={inCart ? cart.lines[p.id]?.qty ?? 0 : 0} onChange={(q) => change(p, q)} onOpen={() => setDetail(p)} />
                ))}
              </View>
            </View>
          ))}
          {!m.open_now ? <T kind="muted" style={{ textAlign: 'center' }}>{S.shop} hozir yopiq — ochilgach bron qilishingiz mumkin.</T> : null}

          {stars.length ? (
            <View style={{ gap: 10, marginTop: 8 }}>
              <T kind="label">Mijozlar sharhlari</T>
              {stars.map((r, i) => (
                <View key={i} style={[s.review, { backgroundColor: t.card, borderColor: t.lineSoft }]}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <T style={{ fontFamily: font.bold }}>{r.first_name || 'Mijoz'}</T>
                    <T kind="small" color={t.orangeInk}>{'★'.repeat(r.stars)}{'☆'.repeat(5 - r.stars)}</T>
                  </View>
                  {r.comment ? <T>{r.comment}</T> : null}
                  <T kind="small">{fmtDateTime(r.created_at)}</T>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      </ScrollView>
      {inCart ? (
        <Pressable onPress={() => router.navigate(`${S.base}/cart` as '/market/cart')} style={[s.cartBar, { backgroundColor: t.primary, bottom: insets.bottom + 16 }]}>
          <Icon n="cart" size={22} color={t.onPrimary} />
          <Text style={[s.cartText, { color: t.onPrimary, flex: 1 }]}>Savat · {cartCount(cart.lines)} ta</Text>
          <Text style={[s.cartText, { color: t.onPrimary }]}>{money(cartTotal(cart.lines))}</Text>
        </Pressable>
      ) : null}
      {detail ? (
        <ProductSheet p={detail} icon={S.item} open={m.open_now} qty={inCart ? cart.lines[detail.id]?.qty ?? 0 : 0}
          onChange={(q) => change(detail, q)} onClose={() => setDetail(null)} />
      ) : null}
    </View>
  );
}

type CardProps = { p: Product; icon: string; open: boolean; qty: number; onChange: (q: number) => void };

function Stepper({ p, qty, onChange, big }: Omit<CardProps, 'icon' | 'open'> & { big?: boolean }) {
  const t = useTheme();
  const st = step(p.unit);
  const atMax = qty + st > maxQty(p);
  return (
    <View style={[s.stepper, { backgroundColor: t.primarySoft, height: big ? 50 : 38 }]}>
      <Pressable onPress={() => onChange(qty - st)} hitSlop={6} style={s.stepBtn}><Icon n={qty - st <= 0 ? 'trash' : 'minus'} size={18} color={t.primary} /></Pressable>
      <Text style={[s.qty, { color: t.primary }]}>{qty} {p.unit === 'dona' ? '' : p.unit}</Text>
      <Pressable onPress={() => onChange(qty + st)} hitSlop={6} style={[s.stepBtn, atMax && { opacity: 0.35 }]}><Icon n="plus" size={18} color={t.primary} /></Pressable>
    </View>
  );
}

function AddButton({ open, onPress, big }: { open: boolean; onPress: () => void; big?: boolean }) {
  const t = useTheme();
  return (
    <Pressable onPress={onPress} disabled={!open} style={[s.add, { backgroundColor: open ? t.primary : t.fill, height: big ? 50 : 38 }]}>
      <Icon n="plus" size={18} color={open ? t.onPrimary : t.muted} />
      <Text style={[s.addText, { color: open ? t.onPrimary : t.muted }]}>Savatga</Text>
    </Pressable>
  );
}

function stockNote(p: Product) {
  const left = maxQty(p);
  return Number.isFinite(left) && left > 0 && left <= 5 ? `${left} ${p.unit} qoldi` : null;
}

function ProductCard({ p, width, icon, open, qty, onChange, onOpen }: CardProps & { width: number; onOpen: () => void }) {
  const t = useTheme();
  const sale = num(p.old_price) > num(p.price);
  const left = stockNote(p);
  return (
    <Pressable onPress={onOpen} style={[s.prod, { width, backgroundColor: t.card, borderColor: qty ? t.primary : t.lineSoft, opacity: p.in_stock ? 1 : 0.5 }]}>
      <View>
        <Cover url={p.image_url} icon={icon} height={width * 0.85} />
        {sale ? (
          <View style={[s.sale, { backgroundColor: t.primary }]}>
            <Text style={s.saleText}>−{Math.round((1 - num(p.price) / num(p.old_price)) * 100)}%</Text>
          </View>
        ) : null}
        {p.rx_required ? <View style={[s.rx, { backgroundColor: t.ink }]}><Text style={[s.saleText, { color: t.onInk }]}>Rx · retsept</Text></View> : null}
        {p.images?.length ? <View style={[s.more, { backgroundColor: 'rgba(0,0,0,0.55)' }]}><Icon n="image" size={12} color="#fff" /><Text style={s.saleText}>{p.images.length + 1}</Text></View> : null}
      </View>
      <View style={{ padding: 10, gap: 4, flex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4, flexWrap: 'wrap' }}>
          <T style={{ fontFamily: font.heavy, fontSize: 16 }}>{money(p.price)}</T>
          {sale ? <T kind="small" style={{ textDecorationLine: 'line-through' }}>{money(p.old_price)}</T> : null}
        </View>
        <T style={{ fontFamily: font.semibold, fontSize: 14 }} numberOfLines={2}>{p.name}</T>
        <T kind="small" numberOfLines={1} color={left ? t.orangeInk : undefined}>{left || p.description || `1 ${p.unit}`}</T>
        <View style={{ flex: 1 }} />
        {!p.in_stock ? <Badge text="Hozir yo'q" /> : qty ? <Stepper p={p} qty={qty} onChange={onChange} />
          : <AddButton open={open} onPress={() => onChange(1)} />}
      </View>
    </Pressable>
  );
}

/** Mahsulot tafsiloti: rasmlarni varaqlash, to'liq tavsif, qoldiq va savat */
function ProductSheet({ p, icon, open, qty, onChange, onClose }: CardProps & { onClose: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [page, setPage] = useState(0);
  const pics = [p.image_url, ...(p.images ?? [])].filter(Boolean) as string[];
  const sale = num(p.old_price) > num(p.price);
  const left = stockNote(p);
  return (
    <Modal visible animationType="slide" transparent onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose} />
      <View style={[s.sheet, { backgroundColor: t.bg, paddingBottom: insets.bottom + 16 }]}>
        {pics.length ? (
          <View>
            <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false}
              onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / width))}>
              {pics.map((u) => <Image key={u} source={imageSrc(u)} style={{ width, height: width * 0.8 }} resizeMode="cover" />)}
            </ScrollView>
            {pics.length > 1 ? (
              <View style={s.dots}>{pics.map((u, i) => <View key={u} style={[s.dot, { backgroundColor: i === page ? '#fff' : 'rgba(255,255,255,0.45)' }]} />)}</View>
            ) : null}
          </View>
        ) : <Cover url={null} icon={icon} height={160} />}
        <Pressable onPress={onClose} hitSlop={10} style={[s.round, { right: 16, top: 14, backgroundColor: t.card, borderColor: t.line }]}>
          <Icon n="close" size={20} />
        </Pressable>
        <View style={{ padding: 16, gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
            <T style={{ fontFamily: font.heavy, fontSize: 24 }}>{money(p.price)}</T>
            {sale ? <T kind="muted" style={{ textDecorationLine: 'line-through' }}>{money(p.old_price)}</T> : null}
            <T kind="small">/ {p.unit}</T>
          </View>
          <T style={{ fontFamily: font.bold, fontSize: 18 }}>{p.name}</T>
          <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
            {p.rx_required ? <Badge text="Retsept bilan beriladi" tone="red" /> : null}
            {left ? <Badge text={left} tone="orange" /> : null}
            {!p.in_stock ? <Badge text="Hozir yo'q" /> : null}
          </View>
          {p.description ? <T kind="muted">{p.description}</T> : null}
          {p.rx_required ? <T kind="small">Bron qilishda shifokor retseptining rasmini yuklaysiz. Dorixona tekshirib tasdiqlaydi.</T> : null}
          <View style={{ marginTop: 6 }}>
            {!p.in_stock ? null : qty ? <Stepper p={p} qty={qty} onChange={onChange} big /> : <AddButton open={open} onPress={() => onChange(1)} big />}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  round: { position: 'absolute', width: 46, height: 46, borderRadius: 23, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  logo: { borderWidth: 4, borderRadius: 22, overflow: 'hidden' },
  call: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  name: { fontFamily: font.heavy, fontSize: 24, letterSpacing: -0.4 },
  chip: { borderRadius: 18, borderWidth: 1, paddingHorizontal: 14, height: 36, justifyContent: 'center' },
  chipText: { fontFamily: font.semibold, fontSize: 14 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  prod: { borderRadius: 18, borderWidth: 1.5, overflow: 'hidden' },
  sale: { position: 'absolute', top: 8, left: 8, borderRadius: 10, paddingHorizontal: 7, paddingVertical: 3 },
  rx: { position: 'absolute', bottom: 8, left: 8, borderRadius: 10, paddingHorizontal: 7, paddingVertical: 3 },
  more: { position: 'absolute', top: 8, right: 8, borderRadius: 10, paddingHorizontal: 6, paddingVertical: 3, flexDirection: 'row', gap: 3, alignItems: 'center' },
  saleText: { color: '#fff', fontFamily: font.heavy, fontSize: 12 },
  add: { flexDirection: 'row', gap: 4, borderRadius: 25, alignItems: 'center', justifyContent: 'center', marginTop: 6 },
  addText: { fontFamily: font.bold, fontSize: 14 },
  stepper: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderRadius: 25, paddingHorizontal: 2, marginTop: 6 },
  stepBtn: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
  qty: { fontFamily: font.heavy, fontSize: 15, textAlign: 'center' },
  cartBar: { position: 'absolute', left: 16, right: 16, height: 58, borderRadius: 29, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 20, elevation: 6 },
  cartText: { fontFamily: font.heavy, fontSize: 15 },
  review: { borderRadius: 16, borderWidth: 1, padding: 12, gap: 4 },
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, borderTopLeftRadius: 24, borderTopRightRadius: 24, overflow: 'hidden', maxHeight: '92%' },
  dots: { position: 'absolute', bottom: 10, alignSelf: 'center', flexDirection: 'row', gap: 6 },
  dot: { width: 7, height: 7, borderRadius: 4 },
});
