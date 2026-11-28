export interface Client {
  id: string;
  name: string;
  phone: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
  isDeleted: boolean;
  isNew: boolean;
}
