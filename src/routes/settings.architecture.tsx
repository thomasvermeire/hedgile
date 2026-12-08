import { ArchitecturePage } from '../architecture/ArchitecturePage';

export const handle = { title: 'Data architecture · Settings · Hedgile' };

export default function Page() {
  return (
    <>
      <p className="breadcrumb">Settings</p>
      <h1>Data architecture</h1>
      <ArchitecturePage />
    </>
  );
}
