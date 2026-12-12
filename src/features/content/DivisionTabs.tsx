"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import Image from "next/image";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { InstagramIcon } from "@/components/icons";

type Member = {
  id: string;
  name: string;
  roleKey: string;
  customRole: string | null;
  photoUrl: string | null;
  instagram: string | null;
};
type Division = {
  id: string;
  kind: string;
  number: number | null;
  slug: string;
  name: string;
  description: string;
  vision: string | null;
  mission: string | null;
  imageUrl: string | null;
  teamPhotoUrl: string | null;
  members: Member[];
  programs: Array<{ title: string; description: string; role: string | null }>;
};

export function DivisionTabs({ divisions }: { divisions: Division[] }) {
  const first = divisions[0];
  const [active, setActive] = useState(first?.slug ?? "");

  if (!first) return null;
  const current = divisions.find((d) => d.slug === active) ?? first;

  return (
    <Tabs value={current.slug} onValueChange={setActive}>
      <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1">
        {divisions.map((d) => (
          <TabsTrigger key={d.id} value={d.slug} className="text-xs sm:text-sm">
            {d.number ? `${d.number}. ` : ""}
            {d.name}
          </TabsTrigger>
        ))}
      </TabsList>
      <TabsContent value={current.slug} className="mt-6">
        <DivisionDetail division={current} />
      </TabsContent>
    </Tabs>
  );
}

function DivisionDetail({ division }: { division: Division }) {
  const t = useTranslations("Council");
  const roleLabel = (m: Member) =>
    m.customRole ?? t(`roles.${m.roleKey}` as "roles.chair");

  const heroUrl = division.imageUrl ?? division.teamPhotoUrl;
  return (
    <div className="space-y-8">
      {heroUrl ? (
        <div className="relative aspect-[16/6] w-full overflow-hidden rounded-2xl">
          <Image src={heroUrl} alt={division.name} fill className="object-cover" sizes="100vw" priority />
        </div>
      ) : null}
      <div>
        <h2 className="text-2xl font-bold">{division.name}</h2>
        <p className="mt-2 text-muted-foreground">{division.description}</p>
      </div>
      {(division.vision || division.mission) && (
        <div className="grid gap-4 md:grid-cols-2">
          {division.vision ? (
            <Card>
              <CardHeader><CardTitle className="text-base">{t("vision")}</CardTitle></CardHeader>
              <CardContent className="text-sm text-muted-foreground">{division.vision}</CardContent>
            </Card>
          ) : null}
          {division.mission ? (
            <Card>
              <CardHeader><CardTitle className="text-base">{t("mission")}</CardTitle></CardHeader>
              <CardContent className="text-sm text-muted-foreground">{division.mission}</CardContent>
            </Card>
          ) : null}
        </div>
      )}
      {division.imageUrl && division.teamPhotoUrl && division.imageUrl !== division.teamPhotoUrl ? (
        <div>
          <h3 className="mb-4 text-lg font-semibold">{t("teamPhoto")}</h3>
          <div className="relative aspect-[16/6] w-full overflow-hidden rounded-2xl">
            <Image src={division.teamPhotoUrl} alt={division.name} fill className="object-cover" sizes="100vw" />
          </div>
        </div>
      ) : null}
      {division.members.length > 0 ? (
        <div>
          <h3 className="mb-4 text-lg font-semibold">{t("members")}</h3>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {division.members.map((m) => (
              <Card key={m.id}>
                <CardContent className="flex flex-col items-center gap-2 pt-6 text-center">
                  <Avatar className="size-16">
                    {m.photoUrl ? <AvatarImage src={m.photoUrl} alt={m.name} /> : null}
                    <AvatarFallback>{m.name.slice(0, 2).toUpperCase()}</AvatarFallback>
                  </Avatar>
                  <p className="font-medium">{m.name}</p>
                  <p className="text-xs text-muted-foreground">{roleLabel(m)}</p>
                  {m.instagram ? (
                    <a
                      href={m.instagram}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-navy-700 hover:underline dark:text-navy-300"
                    >
                      <InstagramIcon className="size-3.5" /> Instagram
                    </a>
                  ) : null}
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      ) : null}
      {division.programs.length > 0 ? (
        <div className="space-y-6">
          <h3 className="text-lg font-semibold">{t("programs")}</h3>
          {(() => {
            const groups = new Map<string, typeof division.programs>();
            for (const prog of division.programs) {
              const key = prog.role ?? "";
              const list = groups.get(key) ?? [];
              list.push(prog);
              groups.set(key, list);
            }
            return [...groups.entries()].map(([role, items]) => (
              <div key={role || "__none__"} className="space-y-3">
                {role ? (
                  <h4 className="text-sm font-semibold text-muted-foreground">
                    {role
                      .split("_")
                      .map((w, i) => (i === 0 ? w.charAt(0).toUpperCase() + w.slice(1) : w))
                      .join(" ")}
                  </h4>
                ) : null}
                <div className="grid gap-4 md:grid-cols-2">
                  {items.map((p, i) => (
                    <Card key={i}>
                      <CardHeader><CardTitle className="text-base">{p.title}</CardTitle></CardHeader>
                      <CardContent className="text-sm text-muted-foreground">{p.description}</CardContent>
                    </Card>
                  ))}
                </div>
              </div>
            ));
          })()}
        </div>
      ) : null}
    </div>
  );
}
