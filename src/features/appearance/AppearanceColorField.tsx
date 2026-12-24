export default function AppearanceColorField({ id, descriptionId, value, onChange }: {
  id: string;
  descriptionId?: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="appearance-color-control">
      <span className="appearance-swatch" aria-hidden="true" style={{ backgroundColor: value }} />
      <span aria-hidden="true">{value.toUpperCase()}</span>
      <input id={id} type="color" aria-describedby={descriptionId} value={value}
        onChange={event => onChange(event.currentTarget.value)} />
    </div>
  );
}
