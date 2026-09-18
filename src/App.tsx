import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export default function App() {
  return (
    <main className="min-h-dvh p-4">
      <h1 className="font-heading text-2xl text-primary">寵物健康記錄</h1>
      <Card className="mt-4 rounded-card shadow-card">
        <CardContent className="p-4">
          <p className="text-muted-foreground">M0 骨架</p>
          <Button className="mt-4 h-11 rounded-pill px-6 font-semibold">主按鈕</Button>
        </CardContent>
      </Card>
    </main>
  );
}
