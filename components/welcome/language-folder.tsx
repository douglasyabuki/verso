import { Folder } from "@/components/ui/folder";

const languagePapers = ["EN-US", "PT-BR"];

export function LanguageFolder() {
  return (
    <div className="welcome-language-folder mx-auto min-w-0 pt-14">
      <Folder
        className="[--folder-paper-radius:0px]"
        items={languagePapers}
        triggerLabel="PDF languages"
        mode="flap"
        variant="matte"
        color="var(--primary)"
        paperColor="var(--paper)"
        tabPosition="left"
        layout="row"
        size={1}
        openOn="click"
        draggable
        zoomOnClick={false}
        peek={false}
        intro={false}
        tilt={0.4}
        bounce={0.5}
        speed={1.5}
        closeOnOutsideClick={false}
      />
    </div>
  );
}
