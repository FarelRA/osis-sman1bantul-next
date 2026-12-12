"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useMutation, useQuery } from "convex/react";
import { QRCodeCanvas } from "qrcode.react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CheckCircle2 } from "lucide-react";

type Attendance = "yes" | "maybe" | "no";

export function RsvpForm({ eventId }: { eventId: Id<"events"> }) {
  const t = useTranslations("Rsvp");
  const submit = useMutation(api.content.events.submitRsvp);
  const [name, setName] = useState("");
  const [attendance, setAttendance] = useState<Attendance>("yes");
  const [guests, setGuests] = useState(1);
  const [phone, setPhone] = useState("");
  const [generation, setGeneration] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [ticketId, setTicketId] = useState<string | null>(null);
  const counts = useQuery(api.content.events.getRsvpCounts, { eventId });
  const [pending, setPending] = useState(false);

  if (sent) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-3 py-6 text-center">
          <CheckCircle2 className="size-6 text-green-600" />
          <p className="font-medium">{t("sent")}</p>
          {ticketId && attendance !== "no" ? (
            <div className="space-y-2">
              <p className="text-sm font-semibold">{t("ticketTitle")}</p>
              <div className="rounded-xl bg-white p-3">
                <QRCodeCanvas value={ticketId} size={144} />
              </div>
              <p className="text-xs text-muted-foreground">{t("ticketHint")}</p>
            </div>
          ) : null}
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("title")}</CardTitle>
      </CardHeader>
      <CardContent>
        <form
          className="grid gap-4 sm:grid-cols-2"
          onSubmit={async (e) => {
            e.preventDefault();
            setError(null);
            if (name.trim().length < 2) return setError(t("nameRequired"));
            if (attendance !== "no" && !phone.trim())
              return setError(t("phoneRequired"));
            setPending(true);
            try {
              const newId = await submit({
                eventId,
                name: name.trim(),
                attendance,
                guests: Math.min(10, Math.max(1, Math.floor(guests) || 1)),
                phone: phone.trim() || undefined,
                message: message.trim() || undefined,
                generation: generation.trim() || undefined,
              });
              setTicketId(newId);
              setSent(true);
            } catch {
              setError(t("genericError"));
            } finally {
              setPending(false);
            }
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="rsvp-name">{t("name")}</Label>
            <Input
              id="rsvp-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </div>
          <div className="space-y-2">
            <Label>{t("attendance")}</Label>
            <Select
              value={attendance}
              onValueChange={(v) => setAttendance(v as Attendance)}
            >
              <SelectTrigger aria-label={t("attendance")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="yes">{t("yes")}</SelectItem>
                <SelectItem value="maybe">{t("maybe")}</SelectItem>
                <SelectItem value="no">{t("no")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="rsvp-guests">{t("guests")}</Label>
            <Input
              id="rsvp-guests"
              type="number"
              min={1}
              max={10}
              value={guests}
              onChange={(e) => setGuests(Number(e.target.value))}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="rsvp-phone">{t("phone")}</Label>
            <Input
              id="rsvp-phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="08xxxxxxxxxx"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="rsvp-generation">{t("generation")}</Label>
            <Input
              id="rsvp-generation"
              value={generation}
              onChange={(e) => setGeneration(e.target.value)}
              placeholder="2024"
            />
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="rsvp-message">{t("message")}</Label>
            <Textarea
              id="rsvp-message"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              rows={3}
            />
          </div>
          {error ? (
            <p role="alert" className="text-sm text-destructive sm:col-span-2">
              {error}
            </p>
          ) : null}
          {counts && counts.total > 0 ? (
            <p className="text-sm text-muted-foreground sm:col-span-2" role="status">
              {t("registeredCount")}: {counts.total} · {t("attendingCount")}:{" "}
              {counts.attendingGuests}
            </p>
          ) : null}
          <Button type="submit" disabled={pending} className="sm:col-span-2">
            {t("submit")}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
