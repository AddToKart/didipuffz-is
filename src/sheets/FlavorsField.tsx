import { Textarea } from '@/components/ui/input'
import { Labelled } from '../ui'

export const parseFlavors = (text: string) => text.split(/[\n,]/).map((f) => f.trim()).filter(Boolean)

export function FlavorsField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const count = parseFlavors(value).length
  return (
    <Labelled label={label} hint={<>One per line. {count > 0 && `${count} to add.`}</>}>
      <Textarea rows={6} placeholder={'Mango\nGrapes\nLychee'} value={value} onChange={(e) => onChange(e.target.value)} />
    </Labelled>
  )
}
