export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      band_sessions: {
        Row: {
          code: string
          created_at: string
          ended: boolean
          expires_at: string
          id: string
          invite_token: string
          leader_id: string
          leader_name: string
          revision: number
          state: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          code?: string
          created_at?: string
          ended?: boolean
          expires_at?: string
          id?: string
          invite_token?: string
          leader_id: string
          leader_name: string
          revision?: number
          state?: NonNullable<Json>
        }
        Update: {
          code?: string
          created_at?: string
          ended?: boolean
          expires_at?: string
          id?: string
          invite_token?: string
          leader_id?: string
          leader_name?: string
          revision?: number
          state?: NonNullable<Json>
        }
        Relationships: []
      }
      catalog_songs: {
        Row: {
          artist: string
          artist_key: string
          audio_marks: Json | null
          audio_url: string | null
          bpm: number
          capo: number
          content: string
          contributed_by: string
          created_at: string
          downloads: number
          genre: string | null
          id: string
          key: string
          playback_contributed_by: string | null
          playback_name: string | null
          playback_path: string | null
          playback_size: number | null
          search_key: string
          source_url: string | null
          title: string
          title_key: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          artist?: string
          artist_key?: string
          audio_marks?: Json | null
          audio_url?: string | null
          bpm?: number
          capo?: number
          content: string
          contributed_by: string
          created_at?: string
          downloads?: number
          genre?: string | null
          id?: string
          key?: string
          playback_contributed_by?: string | null
          playback_name?: string | null
          playback_path?: string | null
          playback_size?: number | null
          search_key?: string
          source_url?: string | null
          title: string
          title_key: string
          updated_at?: string
        }
        Update: {
          artist?: string
          artist_key?: string
          audio_marks?: Json | null
          audio_url?: string | null
          bpm?: number
          capo?: number
          content?: string
          contributed_by?: string
          created_at?: string
          downloads?: number
          genre?: string | null
          id?: string
          key?: string
          playback_contributed_by?: string | null
          playback_name?: string | null
          playback_path?: string | null
          playback_size?: number | null
          search_key?: string
          source_url?: string | null
          title?: string
          title_key?: string
          updated_at?: string
        }
        Relationships: []
      }
      setlists: {
        Row: {
          data: NonNullable<Json>
          deleted: boolean
          id: string
          updated_at: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          data?: NonNullable<Json>
          deleted?: boolean
          id: string
          updated_at: number
          user_id: string
        }
        Update: {
          data?: NonNullable<Json>
          deleted?: boolean
          id?: string
          updated_at?: number
          user_id?: string
        }
        Relationships: []
      }
      song_vs: {
        Row: {
          artist: string
          bpm: number | null
          catalog_id: string | null
          created_at: string
          deleted: boolean
          duration_seconds: number
          id: string
          original_key: string
          owner_id: string | null
          rights_accepted_at: string | null
          song_id: string | null
          source: string
          status: string
          title: string
          updated_at: string
          visibility: string
        }
        ComputedFields: never
        Insert: {
          artist?: string
          bpm?: number | null
          catalog_id?: string | null
          created_at?: string
          deleted?: boolean
          duration_seconds?: number
          id?: string
          original_key?: string
          owner_id?: string | null
          rights_accepted_at?: string | null
          song_id?: string | null
          source?: string
          status?: string
          title?: string
          updated_at?: string
          visibility?: string
        }
        Update: {
          artist?: string
          bpm?: number | null
          catalog_id?: string | null
          created_at?: string
          deleted?: boolean
          duration_seconds?: number
          id?: string
          original_key?: string
          owner_id?: string | null
          rights_accepted_at?: string | null
          song_id?: string | null
          source?: string
          status?: string
          title?: string
          updated_at?: string
          visibility?: string
        }
        Relationships: []
      }
      songs: {
        Row: {
          data: NonNullable<Json>
          deleted: boolean
          id: string
          updated_at: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          data?: NonNullable<Json>
          deleted?: boolean
          id: string
          updated_at: number
          user_id: string
        }
        Update: {
          data?: NonNullable<Json>
          deleted?: boolean
          id?: string
          updated_at?: number
          user_id?: string
        }
        Relationships: []
      }
      vs_stems: {
        Row: {
          channel_key: string
          checksum: string | null
          created_at: string
          duration_seconds: number
          format: string
          id: string
          label: string
          sample_rate: number | null
          size_bytes: number
          sort_order: number
          storage_path: string
          vs_id: string
        }
        ComputedFields: never
        Insert: {
          channel_key?: string
          checksum?: string | null
          created_at?: string
          duration_seconds?: number
          format: string
          id?: string
          label: string
          sample_rate?: number | null
          size_bytes: number
          sort_order?: number
          storage_path: string
          vs_id: string
        }
        Update: {
          channel_key?: string
          checksum?: string | null
          created_at?: string
          duration_seconds?: number
          format?: string
          id?: string
          label?: string
          sample_rate?: number | null
          size_bytes?: number
          sort_order?: number
          storage_path?: string
          vs_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "vs_stems_vs_id_fkey"
            columns: ["vs_id"]
            isOneToOne: false
            referencedRelation: "song_vs"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      band_can_listen: { Args: { topic: string }; Returns: boolean }
      band_snapshot: {
        Args: { session_code: string; token: string }
        Returns: Json
      }
      search_catalog_artists: {
        Args: { max_rows?: number; words: string[] }
        Returns: {
          artist: string
          songs: number
        }[]
      }
      search_catalog_songs: {
        Args: { max_rows?: number; words: string[] }
        Returns: {
          artist: string
          id: string
          key: string
          title: string
        }[]
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
