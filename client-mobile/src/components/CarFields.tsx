/** Mashina maydonlari: rusumi, davlat raqami va (kerak bo'lsa) turi */
import { CLASSES, type CarClass } from '../api/auto';
import { Chips, Field, Input } from './form';

export type CarDraft = { model: string; plate: string; car_class: CarClass };

export function CarFields({ value, onChange, withClass }: { value: CarDraft; onChange: (v: CarDraft) => void; withClass?: boolean }) {
  return (
    <>
      <Field label="Rusumi">
        <Input value={value.model} onChangeText={(model) => onChange({ ...value, model })} placeholder="Masalan: Cobalt" maxLength={60} />
      </Field>
      <Field label="Davlat raqami (ixtiyoriy)">
        <Input value={value.plate} onChangeText={(plate) => onChange({ ...value, plate: plate.toUpperCase() })} placeholder="50 A 777 AA" maxLength={20} />
      </Field>
      {withClass ? <Field label="Turi"><Chips items={CLASSES} value={value.car_class} onChange={(c) => onChange({ ...value, car_class: c })} /></Field> : null}
    </>
  );
}
