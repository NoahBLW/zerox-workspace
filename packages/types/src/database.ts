export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: {
      mail_accounts: {
        Row: {
          auth_method: string;
          created_at: string;
          display_name: string | null;
          email_address: string;
          id: string;
          imap_host: string | null;
          imap_port: number | null;
          last_error: string | null;
          last_synced_at: string | null;
          provider: string;
          saves_sent: boolean;
          sender_name: string | null;
          smtp_host: string | null;
          smtp_port: number | null;
          status: string;
          updated_at: string;
          user_id: string;
          username: string | null;
        };
        ComputedFields: never;
        Insert: {
          auth_method?: string;
          created_at?: string;
          display_name?: string | null;
          email_address: string;
          id?: string;
          imap_host?: string | null;
          imap_port?: number | null;
          last_error?: string | null;
          last_synced_at?: string | null;
          provider: string;
          saves_sent?: boolean;
          sender_name?: string | null;
          smtp_host?: string | null;
          smtp_port?: number | null;
          status?: string;
          updated_at?: string;
          user_id?: string;
          username?: string | null;
        };
        Update: {
          auth_method?: string;
          created_at?: string;
          display_name?: string | null;
          email_address?: string;
          id?: string;
          imap_host?: string | null;
          imap_port?: number | null;
          last_error?: string | null;
          last_synced_at?: string | null;
          provider?: string;
          saves_sent?: boolean;
          sender_name?: string | null;
          smtp_host?: string | null;
          smtp_port?: number | null;
          status?: string;
          updated_at?: string;
          user_id?: string;
          username?: string | null;
        };
        Relationships: [];
      };
      mail_folders: {
        Row: {
          account_id: string;
          highest_modseq: string | null;
          history_complete: boolean;
          id: string;
          last_synced_at: string | null;
          name: string;
          path: string;
          remote_id: string | null;
          role: string | null;
          sync_token: string | null;
          uid_next: number | null;
          uid_validity: number | null;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          account_id: string;
          highest_modseq?: string | null;
          history_complete?: boolean;
          id?: string;
          last_synced_at?: string | null;
          name: string;
          path: string;
          remote_id?: string | null;
          role?: string | null;
          sync_token?: string | null;
          uid_next?: number | null;
          uid_validity?: number | null;
          user_id?: string;
        };
        Update: {
          account_id?: string;
          highest_modseq?: string | null;
          history_complete?: boolean;
          id?: string;
          last_synced_at?: string | null;
          name?: string;
          path?: string;
          remote_id?: string | null;
          role?: string | null;
          sync_token?: string | null;
          uid_next?: number | null;
          uid_validity?: number | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "mail_folders_account_id_user_id_fkey";
            columns: ["account_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "mail_accounts";
            referencedColumns: ["id", "user_id"];
          },
        ];
      };
      mail_messages: {
        Row: {
          account_id: string;
          cc_addresses: NonNullable<Json>;
          folder_id: string;
          from_address: string | null;
          from_name: string | null;
          has_attachments: boolean;
          id: string;
          in_reply_to: string | null;
          is_answered: boolean;
          is_draft: boolean;
          is_flagged: boolean;
          is_seen: boolean;
          message_id: string | null;
          received_at: string;
          remote_id: string | null;
          search: unknown;
          sent_at: string | null;
          size_bytes: number | null;
          snippet: string | null;
          subject: string | null;
          thread_key: string | null;
          to_addresses: NonNullable<Json>;
          uid: number | null;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          account_id: string;
          cc_addresses?: NonNullable<Json>;
          folder_id: string;
          from_address?: string | null;
          from_name?: string | null;
          has_attachments?: boolean;
          id?: string;
          in_reply_to?: string | null;
          is_answered?: boolean;
          is_draft?: boolean;
          is_flagged?: boolean;
          is_seen?: boolean;
          message_id?: string | null;
          received_at: string;
          remote_id?: string | null;
          search?: never;
          sent_at?: string | null;
          size_bytes?: number | null;
          snippet?: string | null;
          subject?: string | null;
          thread_key?: string | null;
          to_addresses?: NonNullable<Json>;
          uid?: number | null;
          user_id?: string;
        };
        Update: {
          account_id?: string;
          cc_addresses?: NonNullable<Json>;
          folder_id?: string;
          from_address?: string | null;
          from_name?: string | null;
          has_attachments?: boolean;
          id?: string;
          in_reply_to?: string | null;
          is_answered?: boolean;
          is_draft?: boolean;
          is_flagged?: boolean;
          is_seen?: boolean;
          message_id?: string | null;
          received_at?: string;
          remote_id?: string | null;
          search?: never;
          sent_at?: string | null;
          size_bytes?: number | null;
          snippet?: string | null;
          subject?: string | null;
          thread_key?: string | null;
          to_addresses?: NonNullable<Json>;
          uid?: number | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "mail_messages_folder_id_account_id_user_id_fkey";
            columns: ["folder_id", "account_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "mail_folders";
            referencedColumns: ["id", "account_id", "user_id"];
          },
        ];
      };
      profiles: {
        Row: {
          accent: string;
          created_at: string;
          display_name: string | null;
          id: string;
          locale: string | null;
          onboarding_completed_at: string | null;
          theme: string;
          updated_at: string;
          workspace_name: string | null;
        };
        ComputedFields: never;
        Insert: {
          accent?: string;
          created_at?: string;
          display_name?: string | null;
          id: string;
          locale?: string | null;
          onboarding_completed_at?: string | null;
          theme?: string;
          updated_at?: string;
          workspace_name?: string | null;
        };
        Update: {
          accent?: string;
          created_at?: string;
          display_name?: string | null;
          id?: string;
          locale?: string | null;
          onboarding_completed_at?: string | null;
          theme?: string;
          updated_at?: string;
          workspace_name?: string | null;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      consume_rate_limit: { Args: { p_action: string; p_limit: number; p_window_seconds: number }; Returns: boolean };
      mail_apply_flags: { Args: { p_flags: Json; p_folder_id: string }; Returns: number };
      mail_apply_remote_flags: { Args: { p_flags: Json; p_folder_id: string }; Returns: number };
      mail_credentials_get: { Args: { p_account_id: string }; Returns: string };
      mail_credentials_set: { Args: { p_account_id: string; p_payload: string }; Returns: undefined };
      mail_folder_counts: {
        Args: Record<PropertyKey, never>;
        Returns: {
          folder_id: string;
          total: number;
          unread: number;
        }[];
      };
      mail_prune_folder: {
        Args: { p_existing: number[]; p_folder_id: string; p_max_uid: number; p_min_uid: number };
        Returns: number;
      };
      mail_prune_remote: { Args: { p_existing: string[]; p_folder_id: string; p_since: string }; Returns: number };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    keyof (DefaultSchema["Tables"] & DefaultSchema["Views"]) | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {},
  },
} as const;
