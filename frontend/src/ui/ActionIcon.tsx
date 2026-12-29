import {ArrowLeft,ArrowRight,Bookmark,Check,Download,Eye,FileText,History,MoreHorizontal,Pencil,Plus,RefreshCw,Save,Search,Trash2,Wand2,X} from 'lucide-react';

const icons={Preview:Eye,Edit:Pencil,Download,History,Rename:Pencil,Tailor:Wand2,Delete:Trash2,
  Close:X,Cancel:X,Save,Add:Plus,Search,Refresh:RefreshCw,Previous:ArrowLeft,Next:ArrowRight,
  'View details':Eye,'Save job':Bookmark,'Customize resume':Wand2,'Review resume':FileText,
  'Save changes':Check,More:MoreHorizontal};
export type ActionIconName=keyof typeof icons;
export default function ActionIcon({name}:{name:ActionIconName}){
  const Icon=icons[name];return <Icon size={16} strokeWidth={1.8} aria-hidden="true"/>;
}
