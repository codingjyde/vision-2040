import { useState } from "react";
import {
  Card,
  Checkbox,
  DatePicker,
  Field,
  RadioGroup,
  SelectField,
  Switch,
  TextInput,
  TextareaField,
  Button,
} from "../../components/erwin";

const deadlines = [
  { date: "2026-12-31", label: "Year-end reporting" },
  { date: "2027-01-15", label: "Phase gate 2 papers" },
];

// Forms: every field has a visible label, helper text and an error message that is tied to the field.
export function FormsSection() {
  const [name, setName] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [date, setDate] = useState<string | null>("2027-01-15");
  const [owner, setOwner] = useState("finance");
  const [format, setFormat] = useState("pdf");
  const [notify, setNotify] = useState(true);
  const [digest, setDigest] = useState(false);
  const nameError = submitted && name.trim() === "" ? "Enter a name for the record." : undefined;

  return (
    <section id="forms" className="erwin-section" aria-labelledby="forms-heading">
      <h2 id="forms-heading">Forms</h2>
      <span className="erwin-example-label">Example</span>

      <Card title="Create a record" eyebrow="Required fields are marked">
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            setSubmitted(true);
          }}
          style={{ display: "grid", gap: "var(--space-4)" }}
        >
          <TextInput
            label="Record name"
            helper="Example: Phase gate 2 readiness note"
            value={name}
            onChange={(event) => setName(event.target.value)}
            error={nameError}
            autoComplete="off"
          />
          <SelectField
            label="Owner group"
            value={owner}
            onChange={(event) => setOwner(event.target.value)}
            options={[
              { value: "finance", label: "Finance" },
              { value: "delivery", label: "Delivery" },
              { value: "assurance", label: "Assurance" },
            ]}
          />
          <TextareaField label="Summary" helper="Example: two or three sentences." rows={4} />
          <DatePicker label="Due date" value={date} onChange={setDate} deadlines={deadlines} helper="Deadlines are marked with a dot." />
          <RadioGroup
            legend="Export format"
            name="export-format"
            value={format}
            onChange={setFormat}
            options={[
              { value: "pdf", label: "PDF", helper: "Best for sharing" },
              { value: "xlsx", label: "Spreadsheet" },
              { value: "csv", label: "CSV", disabled: true },
            ]}
          />
          <Checkbox label="Send me a reminder before the due date" checked={notify} onChange={(event) => setNotify(event.target.checked)} />
          <Switch label="Weekly digest" checked={digest} onChange={setDigest} helper="Example setting. Off by default." />
          <div>
            <Button type="submit" variant="primary">
              Save record
            </Button>
          </div>
        </form>
        {submitted && name.trim() !== "" && <p className="erwin-helper">Example: the record would be saved here.</p>}
      </Card>

      <Field id="example-field" label="Field with a plain error" error="Example error. Describe what to change.">
        {(describedBy, invalid) => (
          <input className="erwin-input" id="example-field" aria-label="Example field with a plain error" aria-describedby={describedBy} aria-invalid={invalid} />
        )}
      </Field>
    </section>
  );
}
