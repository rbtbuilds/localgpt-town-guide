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
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      audit_log: {
        Row: {
          action: string
          actor_id: string | null
          after_jsonb: Json | null
          before_jsonb: Json | null
          created_at: string
          entity_id: string | null
          entity_type: string
          id: number
          metadata: Json
        }
        Insert: {
          action: string
          actor_id?: string | null
          after_jsonb?: Json | null
          before_jsonb?: Json | null
          created_at?: string
          entity_id?: string | null
          entity_type: string
          id?: number
          metadata?: Json
        }
        Update: {
          action?: string
          actor_id?: string | null
          after_jsonb?: Json | null
          before_jsonb?: Json | null
          created_at?: string
          entity_id?: string | null
          entity_type?: string
          id?: number
          metadata?: Json
        }
        Relationships: []
      }
      bookings: {
        Row: {
          contact_email: string
          contact_name: string
          created_at: string
          id: string
          merchant_id: string
          notes: string | null
          party_size: number
          requested_for: string
          source: string
          status: string
        }
        Insert: {
          contact_email: string
          contact_name: string
          created_at?: string
          id?: string
          merchant_id: string
          notes?: string | null
          party_size: number
          requested_for: string
          source?: string
          status?: string
        }
        Update: {
          contact_email?: string
          contact_name?: string
          created_at?: string
          id?: string
          merchant_id?: string
          notes?: string | null
          party_size?: number
          requested_for?: string
          source?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "bookings_merchant_id_fkey"
            columns: ["merchant_id"]
            isOneToOne: false
            referencedRelation: "merchants"
            referencedColumns: ["id"]
          },
        ]
      }
      events: {
        Row: {
          all_day: boolean
          category: string | null
          cost: string | null
          created_at: string
          description: string | null
          end_at: string | null
          id: string
          image_url: string | null
          slug: string
          source: string | null
          source_url: string | null
          start_at: string
          title: string
          town_slug: string
          updated_at: string
          venue: string | null
        }
        Insert: {
          all_day?: boolean
          category?: string | null
          cost?: string | null
          created_at?: string
          description?: string | null
          end_at?: string | null
          id?: string
          image_url?: string | null
          slug: string
          source?: string | null
          source_url?: string | null
          start_at: string
          title: string
          town_slug: string
          updated_at?: string
          venue?: string | null
        }
        Update: {
          all_day?: boolean
          category?: string | null
          cost?: string | null
          created_at?: string
          description?: string | null
          end_at?: string | null
          id?: string
          image_url?: string | null
          slug?: string
          source?: string | null
          source_url?: string | null
          start_at?: string
          title?: string
          town_slug?: string
          updated_at?: string
          venue?: string | null
        }
        Relationships: []
      }
      items: {
        Row: {
          allergens_jsonb: Json
          availability_jsonb: Json
          available: boolean
          created_at: string
          description: string | null
          id: string
          image_url: string | null
          is_food: boolean
          menu_id: string
          merchant_id: string
          name: string
          position: number
          price_cents: number
          requires_age_check: boolean
          updated_at: string
        }
        Insert: {
          allergens_jsonb?: Json
          availability_jsonb?: Json
          available?: boolean
          created_at?: string
          description?: string | null
          id?: string
          image_url?: string | null
          is_food?: boolean
          menu_id: string
          merchant_id: string
          name: string
          position?: number
          price_cents: number
          requires_age_check?: boolean
          updated_at?: string
        }
        Update: {
          allergens_jsonb?: Json
          availability_jsonb?: Json
          available?: boolean
          created_at?: string
          description?: string | null
          id?: string
          image_url?: string | null
          is_food?: boolean
          menu_id?: string
          merchant_id?: string
          name?: string
          position?: number
          price_cents?: number
          requires_age_check?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "items_menu_id_fkey"
            columns: ["menu_id"]
            isOneToOne: false
            referencedRelation: "menus"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "items_merchant_id_fkey"
            columns: ["merchant_id"]
            isOneToOne: false
            referencedRelation: "merchants"
            referencedColumns: ["id"]
          },
        ]
      }
      listings: {
        Row: {
          address_jsonb: Json
          created_at: string
          description: string | null
          gallery_jsonb: Json
          geo_lat: number | null
          geo_lng: number | null
          gloriafood_cuid: string | null
          gloriafood_ruid: string | null
          hero_image_url: string | null
          hours_jsonb: Json
          id: string
          merchant_id: string
          merchant_name_cached: string | null
          published: boolean
          search_vector: unknown
          tagline: string | null
          tags: string[]
          tier: string
          town_id: string
          updated_at: string
        }
        Insert: {
          address_jsonb?: Json
          created_at?: string
          description?: string | null
          gallery_jsonb?: Json
          geo_lat?: number | null
          geo_lng?: number | null
          gloriafood_cuid?: string | null
          gloriafood_ruid?: string | null
          hero_image_url?: string | null
          hours_jsonb?: Json
          id?: string
          merchant_id: string
          merchant_name_cached?: string | null
          published?: boolean
          search_vector?: unknown
          tagline?: string | null
          tags?: string[]
          tier?: string
          town_id: string
          updated_at?: string
        }
        Update: {
          address_jsonb?: Json
          created_at?: string
          description?: string | null
          gallery_jsonb?: Json
          geo_lat?: number | null
          geo_lng?: number | null
          gloriafood_cuid?: string | null
          gloriafood_ruid?: string | null
          hero_image_url?: string | null
          hours_jsonb?: Json
          id?: string
          merchant_id?: string
          merchant_name_cached?: string | null
          published?: boolean
          search_vector?: unknown
          tagline?: string | null
          tags?: string[]
          tier?: string
          town_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "listings_merchant_id_fkey"
            columns: ["merchant_id"]
            isOneToOne: true
            referencedRelation: "merchants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "listings_town_id_fkey"
            columns: ["town_id"]
            isOneToOne: false
            referencedRelation: "towns"
            referencedColumns: ["id"]
          },
        ]
      }
      menus: {
        Row: {
          active: boolean
          active_windows: Json
          created_at: string
          id: string
          merchant_id: string
          name: string
          position: number
        }
        Insert: {
          active?: boolean
          active_windows?: Json
          created_at?: string
          id?: string
          merchant_id: string
          name?: string
          position?: number
        }
        Update: {
          active?: boolean
          active_windows?: Json
          created_at?: string
          id?: string
          merchant_id?: string
          name?: string
          position?: number
        }
        Relationships: [
          {
            foreignKeyName: "menus_merchant_id_fkey"
            columns: ["merchant_id"]
            isOneToOne: false
            referencedRelation: "merchants"
            referencedColumns: ["id"]
          },
        ]
      }
      merchants: {
        Row: {
          category: Database["public"]["Enums"]["merchant_category"]
          contact_email: string
          contact_phone: string | null
          created_at: string
          gallery: Json
          hero_image_url: string | null
          id: string
          name: string
          owner_user_id: string | null
          slug: string
          sponsor_tier: Database["public"]["Enums"]["sponsor_tier_enum"] | null
          status: Database["public"]["Enums"]["merchant_status"]
          stripe_account_id: string | null
          stripe_customer_id: string | null
          town_id: string
          updated_at: string
          website_url: string | null
        }
        Insert: {
          category: Database["public"]["Enums"]["merchant_category"]
          contact_email: string
          contact_phone?: string | null
          created_at?: string
          gallery?: Json
          hero_image_url?: string | null
          id?: string
          name: string
          owner_user_id?: string | null
          slug: string
          sponsor_tier?: Database["public"]["Enums"]["sponsor_tier_enum"] | null
          status?: Database["public"]["Enums"]["merchant_status"]
          stripe_account_id?: string | null
          stripe_customer_id?: string | null
          town_id: string
          updated_at?: string
          website_url?: string | null
        }
        Update: {
          category?: Database["public"]["Enums"]["merchant_category"]
          contact_email?: string
          contact_phone?: string | null
          created_at?: string
          gallery?: Json
          hero_image_url?: string | null
          id?: string
          name?: string
          owner_user_id?: string | null
          slug?: string
          sponsor_tier?: Database["public"]["Enums"]["sponsor_tier_enum"] | null
          status?: Database["public"]["Enums"]["merchant_status"]
          stripe_account_id?: string | null
          stripe_customer_id?: string | null
          town_id?: string
          updated_at?: string
          website_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "merchants_town_id_fkey"
            columns: ["town_id"]
            isOneToOne: false
            referencedRelation: "towns"
            referencedColumns: ["id"]
          },
        ]
      }
      modifiers: {
        Row: {
          id: string
          item_id: string
          max_select: number
          name: string
          position: number
          price_delta_cents: number
          required: boolean
        }
        Insert: {
          id?: string
          item_id: string
          max_select?: number
          name: string
          position?: number
          price_delta_cents?: number
          required?: boolean
        }
        Update: {
          id?: string
          item_id?: string
          max_select?: number
          name?: string
          position?: number
          price_delta_cents?: number
          required?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "modifiers_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
        ]
      }
      park_merchants: {
        Row: {
          added_at: string
          delivery_radius_m: number
          merchant_id: string
          park_id: string
        }
        Insert: {
          added_at?: string
          delivery_radius_m?: number
          merchant_id: string
          park_id: string
        }
        Update: {
          added_at?: string
          delivery_radius_m?: number
          merchant_id?: string
          park_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "park_merchants_merchant_id_fkey"
            columns: ["merchant_id"]
            isOneToOne: false
            referencedRelation: "merchants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "park_merchants_park_id_fkey"
            columns: ["park_id"]
            isOneToOne: false
            referencedRelation: "parks"
            referencedColumns: ["id"]
          },
        ]
      }
      parks: {
        Row: {
          concierge_config: Json
          contact_email: string | null
          contract_expires_at: string | null
          contract_signed_at: string | null
          created_at: string
          exclusivity_radius_postcodes: string[]
          hero_image_url: string | null
          id: string
          name: string
          slug: string
          town_id: string
          website_url: string | null
        }
        Insert: {
          concierge_config?: Json
          contact_email?: string | null
          contract_expires_at?: string | null
          contract_signed_at?: string | null
          created_at?: string
          exclusivity_radius_postcodes?: string[]
          hero_image_url?: string | null
          id?: string
          name: string
          slug: string
          town_id: string
          website_url?: string | null
        }
        Update: {
          concierge_config?: Json
          contact_email?: string | null
          contract_expires_at?: string | null
          contract_signed_at?: string | null
          created_at?: string
          exclusivity_radius_postcodes?: string[]
          hero_image_url?: string | null
          id?: string
          name?: string
          slug?: string
          town_id?: string
          website_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "parks_town_id_fkey"
            columns: ["town_id"]
            isOneToOne: false
            referencedRelation: "towns"
            referencedColumns: ["id"]
          },
        ]
      }
      processed_webhooks: {
        Row: {
          event_id: string
          processed_at: string
          source: string
        }
        Insert: {
          event_id: string
          processed_at?: string
          source: string
        }
        Update: {
          event_id?: string
          processed_at?: string
          source?: string
        }
        Relationships: []
      }
      rag_chunks: {
        Row: {
          content: string
          created_at: string
          id: string
          metadata: Json
          source_id: string
          source_type: string
          source_url: string | null
          updated_at: string
        }
        Insert: {
          content: string
          created_at?: string
          id?: string
          metadata?: Json
          source_id: string
          source_type: string
          source_url?: string | null
          updated_at?: string
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          metadata?: Json
          source_id?: string
          source_type?: string
          source_url?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      rag_embeddings: {
        Row: {
          chunk_id: string
          embedding: string | null
        }
        Insert: {
          chunk_id: string
          embedding?: string | null
        }
        Update: {
          chunk_id?: string
          embedding?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "rag_embeddings_chunk_id_fkey"
            columns: ["chunk_id"]
            isOneToOne: true
            referencedRelation: "rag_chunks"
            referencedColumns: ["id"]
          },
        ]
      }
      subscriptions: {
        Row: {
          cancel_at_period_end: boolean
          created_at: string
          current_period_end: string
          current_period_start: string
          id: string
          merchant_id: string
          plan: Database["public"]["Enums"]["subscription_plan"]
          prepay_annual: boolean
          price_cents: number
          status: Database["public"]["Enums"]["subscription_status"]
          stripe_subscription_id: string
          updated_at: string
        }
        Insert: {
          cancel_at_period_end?: boolean
          created_at?: string
          current_period_end: string
          current_period_start: string
          id?: string
          merchant_id: string
          plan: Database["public"]["Enums"]["subscription_plan"]
          prepay_annual?: boolean
          price_cents: number
          status: Database["public"]["Enums"]["subscription_status"]
          stripe_subscription_id: string
          updated_at?: string
        }
        Update: {
          cancel_at_period_end?: boolean
          created_at?: string
          current_period_end?: string
          current_period_start?: string
          id?: string
          merchant_id?: string
          plan?: Database["public"]["Enums"]["subscription_plan"]
          prepay_annual?: boolean
          price_cents?: number
          status?: Database["public"]["Enums"]["subscription_status"]
          stripe_subscription_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "subscriptions_merchant_id_fkey"
            columns: ["merchant_id"]
            isOneToOne: false
            referencedRelation: "merchants"
            referencedColumns: ["id"]
          },
        ]
      }
      towns: {
        Row: {
          config_jsonb: Json
          created_at: string
          domain: string
          id: string
          name: string
          slug: string
        }
        Insert: {
          config_jsonb?: Json
          created_at?: string
          domain: string
          id?: string
          name: string
          slug: string
        }
        Update: {
          config_jsonb?: Json
          created_at?: string
          domain?: string
          id?: string
          name?: string
          slug?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      gc_orphaned_chunks: { Args: { valid_ids: string[] }; Returns: number }
      match_chunks: {
        Args: {
          match_count?: number
          match_threshold?: number
          query_embedding: string
        }
        Returns: {
          chunk_id: string
          content: string
          metadata: Json
          similarity: number
          source_id: string
          source_type: string
          source_url: string
        }[]
      }
      match_sponsored_merchants: {
        Args: {
          limit_count?: number
          min_similarity?: number
          query_embedding: string
        }
        Returns: {
          category: string
          merchant_id: string
          name: string
          similarity: number
          slug: string
          sponsor_tier: Database["public"]["Enums"]["sponsor_tier_enum"]
          tags: string[]
        }[]
      }
    }
    Enums: {
      merchant_category:
        | "takeaway"
        | "restaurant"
        | "cafe"
        | "pub"
        | "retail"
        | "pharmacy"
        | "salon"
        | "services"
        | "other"
      merchant_status: "pending" | "active" | "paused" | "cancelled"
      sponsor_tier_enum: "bronze" | "silver" | "gold" | "platinum"
      subscription_plan:
        | "listing"
        | "ordering"
        | "combo"
        | "featured"
        | "park_addon"
      subscription_status:
        | "trialing"
        | "active"
        | "past_due"
        | "canceled"
        | "incomplete"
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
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
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      merchant_category: [
        "takeaway",
        "restaurant",
        "cafe",
        "pub",
        "retail",
        "pharmacy",
        "salon",
        "services",
        "other",
      ],
      merchant_status: ["pending", "active", "paused", "cancelled"],
      sponsor_tier_enum: ["bronze", "silver", "gold", "platinum"],
      subscription_plan: [
        "listing",
        "ordering",
        "combo",
        "featured",
        "park_addon",
      ],
      subscription_status: [
        "trialing",
        "active",
        "past_due",
        "canceled",
        "incomplete",
      ],
    },
  },
} as const
